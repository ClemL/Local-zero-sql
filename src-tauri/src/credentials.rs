use serde::{Deserialize, Serialize};

pub const CREDENTIAL_PREFIX: &str = "LocalZeroSQL:connection:";
const MAX_CREDENTIAL_BLOB_BYTES: usize = 2560;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SavedConnectionProfile {
    pub id: String,
    pub name: String,
    pub environment: String, // "dev" | "staging" | "prod"
    pub read_only: bool,
    #[serde(default)]
    pub distant: bool,
    pub data_source: String,
    pub initial_catalog: String,
    pub auth_mode: String,
    pub connection_string: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SavedConnectionSummary {
    pub id: String,
    pub name: String,
    pub environment: String,
    pub read_only: bool,
    #[serde(default)]
    pub distant: bool,
    pub data_source: String,
    pub initial_catalog: String,
    pub auth_mode: String,
}

impl From<&SavedConnectionProfile> for SavedConnectionSummary {
    fn from(profile: &SavedConnectionProfile) -> Self {
        Self {
            id: profile.id.clone(),
            name: profile.name.clone(),
            environment: profile.environment.clone(),
            read_only: profile.read_only,
            distant: profile.distant,
            data_source: profile.data_source.clone(),
            initial_catalog: profile.initial_catalog.clone(),
            auth_mode: profile.auth_mode.clone(),
        }
    }
}

fn target_name(id: &str) -> String {
    format!("{CREDENTIAL_PREFIX}{id}")
}

#[cfg(windows)]
mod platform {
    use super::*;
    use std::ffi::c_void;
    use std::os::windows::ffi::OsStrExt;
    use std::ptr;
    use windows_sys::Win32::Foundation::{GetLastError, ERROR_NOT_FOUND, FILETIME};
    use windows_sys::Win32::Security::Credentials::{
        CredDeleteW, CredEnumerateW, CredFree, CredReadW, CredWriteW, CREDENTIALW,
        CRED_PERSIST_LOCAL_MACHINE, CRED_TYPE_GENERIC,
    };

    fn to_wide_null(s: &str) -> Vec<u16> {
        std::ffi::OsStr::new(s)
            .encode_wide()
            .chain(std::iter::once(0))
            .collect()
    }

    pub fn write_profile(profile: &SavedConnectionProfile) -> Result<(), String> {
        let mut blob = serde_json::to_vec(profile)
            .map_err(|e| format!("Failed to serialize connection profile: {e}"))?;

        if blob.len() > MAX_CREDENTIAL_BLOB_BYTES {
            return Err(format!(
                "Connection profile exceeds Windows Credential Manager limit ({MAX_CREDENTIAL_BLOB_BYTES} bytes)."
            ));
        }

        let mut target = to_wide_null(&target_name(&profile.id));
        let mut user = to_wide_null(&profile.name);
        let mut comment = to_wide_null(&format!(
            "LocalZeroSQL ({}) - {}",
            profile.environment, profile.data_source
        ));

        let cred = CREDENTIALW {
            Flags: 0,
            Type: CRED_TYPE_GENERIC,
            TargetName: target.as_mut_ptr(),
            Comment: comment.as_mut_ptr(),
            LastWritten: FILETIME {
                dwLowDateTime: 0,
                dwHighDateTime: 0,
            },
            CredentialBlobSize: blob.len() as u32,
            CredentialBlob: blob.as_mut_ptr(),
            Persist: CRED_PERSIST_LOCAL_MACHINE,
            AttributeCount: 0,
            Attributes: ptr::null_mut(),
            TargetAlias: ptr::null_mut(),
            UserName: user.as_mut_ptr(),
        };

        let ok = unsafe { CredWriteW(&cred, 0) };
        if ok == 0 {
            let err = unsafe { GetLastError() };
            return Err(format!("Windows Credential Manager CredWriteW failed (error {err})."));
        }

        Ok(())
    }

    pub fn read_profile(id: &str) -> Result<Option<SavedConnectionProfile>, String> {
        let target = to_wide_null(&target_name(id));
        let mut cred_ptr: *mut CREDENTIALW = ptr::null_mut();

        let ok = unsafe { CredReadW(target.as_ptr(), CRED_TYPE_GENERIC, 0, &mut cred_ptr) };
        if ok == 0 {
            let err = unsafe { GetLastError() };
            if err == ERROR_NOT_FOUND {
                return Ok(None);
            }
            return Err(format!("Windows Credential Manager CredReadW failed (error {err})."));
        }

        let result = unsafe {
            let cred = &*cred_ptr;
            let bytes = std::slice::from_raw_parts(
                cred.CredentialBlob,
                cred.CredentialBlobSize as usize,
            );
            serde_json::from_slice::<SavedConnectionProfile>(bytes)
                .map(Some)
                .map_err(|e| format!("Failed to deserialize credential blob: {e}"))
        };

        unsafe {
            CredFree(cred_ptr as *const c_void);
        }

        result
    }

    pub fn delete_profile(id: &str) -> Result<bool, String> {
        let target = to_wide_null(&target_name(id));
        let ok = unsafe { CredDeleteW(target.as_ptr(), CRED_TYPE_GENERIC, 0) };
        if ok == 0 {
            let err = unsafe { GetLastError() };
            if err == ERROR_NOT_FOUND {
                return Ok(false);
            }
            return Err(format!("Windows Credential Manager CredDeleteW failed (error {err})."));
        }
        Ok(true)
    }

    pub fn list_profiles() -> Result<Vec<SavedConnectionProfile>, String> {
        let filter = to_wide_null(&format!("{CREDENTIAL_PREFIX}*"));
        let mut count: u32 = 0;
        let mut creds_ptr: *mut *mut CREDENTIALW = ptr::null_mut();

        let ok = unsafe { CredEnumerateW(filter.as_ptr(), 0, &mut count, &mut creds_ptr) };
        if ok == 0 {
            let err = unsafe { GetLastError() };
            if err == ERROR_NOT_FOUND {
                return Ok(Vec::new());
            }
            return Err(format!(
                "Windows Credential Manager CredEnumerateW failed (error {err})."
            ));
        }

        let mut profiles = Vec::with_capacity(count as usize);
        unsafe {
            let slice = std::slice::from_raw_parts(creds_ptr, count as usize);
            for &cred_ptr in slice {
                if cred_ptr.is_null() {
                    continue;
                }
                let cred = &*cred_ptr;
                if cred.CredentialBlob.is_null() || cred.CredentialBlobSize == 0 {
                    continue;
                }
                let bytes = std::slice::from_raw_parts(
                    cred.CredentialBlob,
                    cred.CredentialBlobSize as usize,
                );
                if let Ok(profile) = serde_json::from_slice::<SavedConnectionProfile>(bytes) {
                    profiles.push(profile);
                }
            }
            CredFree(creds_ptr as *const c_void);
        }

        profiles.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
        Ok(profiles)
    }
}

/// Non-Windows in-memory store used strictly for local development/testing on Linux/macOS.
/// Still honors the zero-plaintext-secrets-on-disk invariant (nothing is ever written to disk).
#[cfg(not(windows))]
mod platform {
    use super::*;
    use std::collections::HashMap;
    use std::sync::{Mutex, OnceLock};

    fn store() -> &'static Mutex<HashMap<String, SavedConnectionProfile>> {
        static STORE: OnceLock<Mutex<HashMap<String, SavedConnectionProfile>>> = OnceLock::new();
        STORE.get_or_init(|| Mutex::new(HashMap::new()))
    }

    pub fn write_profile(profile: &SavedConnectionProfile) -> Result<(), String> {
        let blob = serde_json::to_vec(profile)
            .map_err(|e| format!("Failed to serialize connection profile: {e}"))?;
        if blob.len() > MAX_CREDENTIAL_BLOB_BYTES {
            return Err(format!(
                "Connection profile exceeds Windows Credential Manager limit ({MAX_CREDENTIAL_BLOB_BYTES} bytes)."
            ));
        }

        let mut map = store().lock().map_err(|_| "Credential store lock poisoned".to_string())?;
        map.insert(target_name(&profile.id), profile.clone());
        Ok(())
    }

    pub fn read_profile(id: &str) -> Result<Option<SavedConnectionProfile>, String> {
        let map = store().lock().map_err(|_| "Credential store lock poisoned".to_string())?;
        Ok(map.get(&target_name(id)).cloned())
    }

    pub fn delete_profile(id: &str) -> Result<bool, String> {
        let mut map = store().lock().map_err(|_| "Credential store lock poisoned".to_string())?;
        Ok(map.remove(&target_name(id)).is_some())
    }

    pub fn list_profiles() -> Result<Vec<SavedConnectionProfile>, String> {
        let map = store().lock().map_err(|_| "Credential store lock poisoned".to_string())?;
        let mut profiles: Vec<_> = map.values().cloned().collect();
        profiles.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
        Ok(profiles)
    }
}

pub fn save_profile(profile: &SavedConnectionProfile) -> Result<(), String> {
    if profile.id.trim().is_empty() {
        return Err("Connection profile ID cannot be empty.".to_string());
    }
    if profile.name.trim().is_empty() {
        return Err("Connection name cannot be empty.".to_string());
    }
    if profile.connection_string.trim().is_empty() {
        return Err("Connection string cannot be empty.".to_string());
    }
    platform::write_profile(profile)
}

pub fn get_profile(id: &str) -> Result<Option<SavedConnectionProfile>, String> {
    platform::read_profile(id)
}

pub fn delete_profile(id: &str) -> Result<bool, String> {
    platform::delete_profile(id)
}

pub fn list_summaries() -> Result<Vec<SavedConnectionSummary>, String> {
    let profiles = platform::list_profiles()?;
    Ok(profiles.iter().map(SavedConnectionSummary::from).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn roundtrip_save_list_get_delete() {
        let profile = SavedConnectionProfile {
            id: "test-conn-1".to_string(),
            name: "Analytics Prod".to_string(),
            environment: "prod".to_string(),
            read_only: true,
            distant: true,
            data_source: "tcp:contoso.database.windows.net,1433".to_string(),
            initial_catalog: "Analytics".to_string(),
            auth_mode: "Entra ID (Interactive / WAM)".to_string(),
            connection_string: "Server=tcp:contoso.database.windows.net,1433;Database=Analytics;Authentication=Active Directory Interactive;".to_string(),
        };

        save_profile(&profile).expect("save should succeed");

        let loaded = get_profile("test-conn-1")
            .expect("read should succeed")
            .expect("profile should exist");
        assert_eq!(loaded, profile);

        let summaries = list_summaries().expect("list should succeed");
        let found = summaries.iter().find(|s| s.id == "test-conn-1").expect("summary found");
        assert_eq!(found.name, "Analytics Prod");
        assert!(found.read_only);
        assert!(found.distant);

        let summary_json = serde_json::to_string(found).expect("serialize summary");
        assert!(!summary_json.contains("connectionString"));

        assert!(delete_profile("test-conn-1").expect("delete should succeed"));
        assert!(get_profile("test-conn-1").expect("read after delete").is_none());
    }
}
