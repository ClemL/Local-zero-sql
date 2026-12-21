use serde_json::{json, Value};
use std::collections::HashMap;
use std::path::PathBuf;
use std::process::Stdio;
use std::sync::atomic::{AtomicI64, AtomicU64, Ordering};
use std::sync::Arc;
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::{Child, ChildStdin, Command};
use tokio::sync::{oneshot, Mutex};
use tokio::time::{timeout, Duration};

type PendingMap = Arc<Mutex<HashMap<u64, oneshot::Sender<Result<Value, String>>>>>;

struct RunningSidecar {
    child: Child,
    stdin: ChildStdin,
}

pub struct SidecarManager {
    inner: Mutex<Option<RunningSidecar>>,
    pending: PendingMap,
    next_id: AtomicU64,
    parent_hwnd: AtomicI64,
}

impl SidecarManager {
    pub fn new() -> Self {
        Self {
            inner: Mutex::new(None),
            pending: Arc::new(Mutex::new(HashMap::new())),
            next_id: AtomicU64::new(1),
            parent_hwnd: AtomicI64::new(0),
        }
    }

    pub fn set_parent_hwnd(&self, hwnd: i64) {
        self.parent_hwnd.store(hwnd, Ordering::SeqCst);
    }

    /// Resolve the .NET 10 sidecar executable path following Tauri externalBin naming conventions,
    /// with a developer fallback to `dotnet run` when running from source.
    fn resolve_sidecar_command(&self) -> Result<(String, Vec<String>), String> {
        let exe_path = std::env::current_exe()
            .map_err(|e| format!("Failed to locate current executable: {e}"))?;
        let exe_dir = exe_path
            .parent()
            .ok_or_else(|| "Current executable has no parent directory".to_string())?;

        #[cfg(windows)]
        let candidates: Vec<PathBuf> = vec![
            exe_dir.join("sql-engine.exe"),
            exe_dir.join("sql-engine-x86_64-pc-windows-msvc.exe"),
            exe_dir.join("binaries").join("sql-engine-x86_64-pc-windows-msvc.exe"),
            PathBuf::from("src-tauri/binaries/sql-engine-x86_64-pc-windows-msvc.exe"),
            PathBuf::from("binaries/sql-engine-x86_64-pc-windows-msvc.exe"),
        ];

        #[cfg(not(windows))]
        let candidates: Vec<PathBuf> = vec![
            exe_dir.join("sql-engine"),
            exe_dir.join("sql-engine-x86_64-unknown-linux-gnu"),
            exe_dir.join("binaries").join("sql-engine-x86_64-unknown-linux-gnu"),
            PathBuf::from("src-tauri/binaries/sql-engine-x86_64-unknown-linux-gnu"),
            PathBuf::from("binaries/sql-engine-x86_64-unknown-linux-gnu"),
        ];

        for candidate in candidates {
            if candidate.is_file() {
                return Ok((candidate.to_string_lossy().into_owned(), Vec::new()));
            }
        }

        // Dev fallback: run the local .NET 10 project directly if present
        let dev_csproj_candidates = [
            PathBuf::from("sidecar/LocalZeroSql.Engine/LocalZeroSql.Engine.csproj"),
            PathBuf::from("../sidecar/LocalZeroSql.Engine/LocalZeroSql.Engine.csproj"),
        ];
        for csproj in dev_csproj_candidates {
            if csproj.is_file() {
                return Ok((
                    "dotnet".to_string(),
                    vec![
                        "run".to_string(),
                        "--project".to_string(),
                        csproj.to_string_lossy().into_owned(),
                        "--no-launch-profile".to_string(),
                    ],
                ));
            }
        }

        Err("Could not locate the LocalZeroSQL .NET 10 sidecar executable (sql-engine). Run the sidecar build script first.".to_string())
    }

    async fn ensure_started<'a>(
        &self,
        guard: &'a mut Option<RunningSidecar>,
    ) -> Result<&'a mut RunningSidecar, String> {
        let needs_spawn = match guard.as_mut() {
            Some(running) => match running.child.try_wait() {
                Ok(Some(_exit_status)) => true,
                Ok(None) => false,
                Err(_) => true,
            },
            None => true,
        };

        if needs_spawn {
            *guard = Some(self.spawn_sidecar()?);
        }

        guard
            .as_mut()
            .ok_or_else(|| "Sidecar failed to initialize".to_string())
    }

    fn spawn_sidecar(&self) -> Result<RunningSidecar, String> {
        let (program, args) = self.resolve_sidecar_command()?;
        let mut cmd = Command::new(&program);
        cmd.args(&args)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true);

        let hwnd = self.parent_hwnd.load(Ordering::SeqCst);
        if hwnd != 0 {
            cmd.env("LOCALZEROSQL_PARENT_HWND", hwnd.to_string());
        }

        // Suppress console window flash on Windows
        #[cfg(windows)]
        {
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }

        let mut child = cmd
            .spawn()
            .map_err(|e| format!("Failed to spawn .NET sidecar ({program}): {e}"))?;

        let stdin = child
            .stdin
            .take()
            .ok_or_else(|| "Failed to capture sidecar stdin".to_string())?;
        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| "Failed to capture sidecar stdout".to_string())?;
        let stderr = child
            .stderr
            .take()
            .ok_or_else(|| "Failed to capture sidecar stderr".to_string())?;

        // Background stdout JSON-RPC response demultiplexer
        let pending = Arc::clone(&self.pending);
        tokio::spawn(async move {
            let mut reader = BufReader::new(stdout).lines();
            while let Ok(Some(line)) = reader.next_line().await {
                if line.trim().is_empty() {
                    continue;
                }
                match serde_json::from_str::<Value>(&line) {
                    Ok(msg) => {
                        if let Some(id) = msg.get("id").and_then(|v| v.as_u64()) {
                            let tx = {
                                let mut map = pending.lock().await;
                                map.remove(&id)
                            };
                            if let Some(tx) = tx {
                                if let Some(err) = msg.get("error") {
                                    let message = err
                                        .get("message")
                                        .and_then(|m| m.as_str())
                                        .unwrap_or("Sidecar RPC error")
                                        .to_string();
                                    let _ = tx.send(Err(message));
                                } else {
                                    let result = msg.get("result").cloned().unwrap_or(Value::Null);
                                    let _ = tx.send(Ok(result));
                                }
                            }
                        }
                    }
                    Err(err) => {
                        eprintln!("[LocalZeroSQL sidecar] Failed to parse JSON-RPC line: {err}");
                    }
                }
            }

            // Fail any remaining inflight requests if sidecar stdout closes unexpectedly
            let mut map = pending.lock().await;
            for (_, tx) in map.drain() {
                let _ = tx.send(Err("SQL engine sidecar process exited unexpectedly.".to_string()));
            }
        });

        // Drain stderr so the pipe never fills up
        tokio::spawn(async move {
            let mut reader = BufReader::new(stderr).lines();
            while let Ok(Some(line)) = reader.next_line().await {
                if !line.trim().is_empty() {
                    eprintln!("[LocalZeroSQL sidecar stderr] {line}");
                }
            }
        });

        Ok(RunningSidecar { child, stdin })
    }

    pub async fn call(&self, method: &str, params: Value) -> Result<Value, String> {
        let id = self.next_id.fetch_add(1, Ordering::Relaxed);
        let (tx, rx) = oneshot::channel();

        {
            let mut map = self.pending.lock().await;
            map.insert(id, tx);
        }

        let payload = json!({
            "jsonrpc": "2.0",
            "id": id,
            "method": method,
            "params": params,
        });

        let mut serialized = serde_json::to_string(&payload)
            .map_err(|e| format!("Failed to serialize JSON-RPC request: {e}"))?;
        serialized.push('\n');

        let write_result = {
            let mut guard = self.inner.lock().await;
            match self.ensure_started(&mut guard).await {
                Ok(running) => {
                    let res = running.stdin.write_all(serialized.as_bytes()).await;
                    if res.is_ok() {
                        running.stdin.flush().await
                    } else {
                        res
                    }
                    .map_err(|e| format!("Failed to write to sidecar stdin: {e}"))
                }
                Err(e) => Err(e),
            }
        };

        if let Err(err) = write_result {
            let mut map = self.pending.lock().await;
            map.remove(&id);
            return Err(err);
        }

        rx.await
            .map_err(|_| "Sidecar response channel closed before reply.".to_string())?
    }

    pub async fn shutdown(&self) {
        let _ = timeout(Duration::from_secs(2), self.call("shutdown", json!({}))).await;
        let mut guard = self.inner.lock().await;
        if let Some(mut running) = guard.take() {
            let _ = running.child.kill().await;
        }
    }
}

impl Default for SidecarManager {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn sidecar_roundtrip_health_and_readonly_guard() {
        let manager = SidecarManager::new();

        let health = manager
            .call("health", json!({}))
            .await
            .expect("health RPC should succeed");
        assert_eq!(health["status"], "ok");

        let parsed = manager
            .call(
                "connection.parse",
                json!({
                    "connectionString": "Server=tcp:demo.database.windows.net,1433;Database=AppDb;Authentication=Active Directory Interactive;"
                }),
            )
            .await
            .expect("connection.parse should succeed");
        assert_eq!(parsed["isValid"], true);
        assert_eq!(parsed["authMode"], "Entra ID (Interactive / WAM)");

        let exec = manager
            .call(
                "query.execute",
                json!({
                    "queryId": "rust-test-1",
                    "connectionString": "Server=localhost;Database=Test;Integrated Security=True;",
                    "sql": "DELETE FROM dbo.Users;",
                    "readOnly": true
                }),
            )
            .await
            .expect("query.execute with ReadOnlyGuard should return result");
        assert_eq!(exec["blockedByReadOnlyGuard"], true);

        let safety = manager
            .call(
                "query.checkSafety",
                json!({ "sql": "UPDATE dbo.Orders SET Status = 'Closed';" }),
            )
            .await
            .expect("query.checkSafety should succeed");
        assert_eq!(safety["isDangerous"], true);
        assert_eq!(safety["statementType"], "UPDATE");

        let danger_exec = manager
            .call(
                "query.execute",
                json!({
                    "queryId": "rust-test-2",
                    "connectionString": "Server=localhost;Database=Test;Integrated Security=True;",
                    "sql": "DELETE FROM dbo.Orders;",
                    "readOnly": false,
                    "confirmDangerousWrite": false
                }),
            )
            .await
            .expect("query.execute should return confirmation gate without connecting");
        assert_eq!(danger_exec["requiresDangerousWriteConfirmation"], true);

        manager.shutdown().await;
    }
}

