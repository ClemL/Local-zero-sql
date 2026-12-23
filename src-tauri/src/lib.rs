pub mod credentials;
pub mod sidecar;

use credentials::{SavedConnectionProfile, SavedConnectionSummary};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sidecar::SidecarManager;
use std::sync::Arc;
#[cfg(windows)]
use tauri::Manager;
use tauri::State;
use uuid::Uuid;

pub struct AppState {
    pub sidecar: Arc<SidecarManager>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveConnectionInput {
    pub id: Option<String>,
    pub name: String,
    pub environment: String,
    pub read_only: bool,
    #[serde(default)]
    pub distant: bool,
    pub connection_string: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TestConnectionInput {
    pub connection_id: Option<String>,
    pub connection_string: Option<String>,
    pub timeout_seconds: Option<i32>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExecuteQueryInput {
    pub query_id: String,
    pub connection_id: String,
    pub sql: String,
    pub read_only: bool,
    pub command_timeout_seconds: Option<i32>,
    pub max_rows_per_result_set: Option<i32>,
    pub database_override: Option<String>,
    pub include_statistics: Option<bool>,
    pub confirm_dangerous_write: Option<bool>,
    pub session_id: Option<String>,
    pub use_pinned_session: Option<bool>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportQueryInput {
    pub query_id: String,
    pub connection_id: String,
    pub sql: String,
    pub output_path: String,
    pub format: String,
    pub read_only: bool,
    pub command_timeout_seconds: Option<i32>,
    pub database_override: Option<String>,
    pub confirm_dangerous_write: Option<bool>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EstimatedPlanInput {
    pub connection_id: String,
    pub sql: String,
    pub database_override: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ParsedConnectionInfo {
    pub data_source: String,
    pub initial_catalog: String,
    pub auth_mode: String,
    pub encrypt: bool,
    pub trust_server_certificate: bool,
    pub is_valid: bool,
    pub error_message: Option<String>,
}

fn resolve_connection_string(connection_id: &str) -> Result<String, String> {
    let profile = credentials::get_profile(connection_id)?
        .ok_or_else(|| format!("Saved connection '{connection_id}' was not found in Credential Manager."))?;
    Ok(if profile.distant {
        keep_connection_open(&profile.connection_string)
    } else {
        profile.connection_string
    })
}

/// Stops the pool from closing its last idle connection, so a distant server is not signed in to again after a
/// few minutes without a query. Every command goes through here, because a different connection string would
/// get a separate pool.
fn keep_connection_open(connection_string: &str) -> String {
    let compact = connection_string.to_lowercase().replace(' ', "");
    if compact.contains("minpoolsize=") {
        return connection_string.to_string();
    }
    format!("{};Min Pool Size=1", connection_string.trim_end_matches([';', ' ']))
}

#[tauri::command]
async fn sidecar_health(state: State<'_, AppState>) -> Result<Value, String> {
    state.sidecar.call("health", json!({})).await
}

#[tauri::command]
fn list_connections() -> Result<Vec<SavedConnectionSummary>, String> {
    credentials::list_summaries()
}

#[tauri::command]
fn get_connection_profile(id: String) -> Result<Option<SavedConnectionProfile>, String> {
    credentials::get_profile(&id)
}

#[tauri::command]
async fn parse_connection_string(
    state: State<'_, AppState>,
    connection_string: String,
) -> Result<ParsedConnectionInfo, String> {
    let val = state
        .sidecar
        .call(
            "connection.parse",
            json!({ "connectionString": connection_string }),
        )
        .await?;
    serde_json::from_value(val).map_err(|e| format!("Invalid parse response from sidecar: {e}"))
}

#[tauri::command]
async fn save_connection(
    state: State<'_, AppState>,
    input: SaveConnectionInput,
) -> Result<SavedConnectionSummary, String> {
    let parsed_val = state
        .sidecar
        .call(
            "connection.parse",
            json!({ "connectionString": input.connection_string }),
        )
        .await?;

    let parsed: ParsedConnectionInfo = serde_json::from_value(parsed_val)
        .map_err(|e| format!("Invalid parse response from sidecar: {e}"))?;

    if !parsed.is_valid {
        return Err(parsed
            .error_message
            .unwrap_or_else(|| "Invalid ADO.NET connection string.".to_string()));
    }

    let id = input
        .id
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| Uuid::new_v4().to_string());

    let environment = match input.environment.to_lowercase().as_str() {
        "prod" | "production" => "prod".to_string(),
        "staging" | "stage" | "uat" => "staging".to_string(),
        _ => "dev".to_string(),
    };

    let profile = SavedConnectionProfile {
        id,
        name: input.name.trim().to_string(),
        environment,
        read_only: input.read_only,
        distant: input.distant,
        data_source: parsed.data_source,
        initial_catalog: parsed.initial_catalog,
        auth_mode: parsed.auth_mode,
        connection_string: input.connection_string.trim().to_string(),
    };

    credentials::save_profile(&profile)?;
    Ok(SavedConnectionSummary::from(&profile))
}

#[tauri::command]
fn delete_connection(id: String) -> Result<bool, String> {
    credentials::delete_profile(&id)
}

#[tauri::command]
async fn test_connection(
    state: State<'_, AppState>,
    input: TestConnectionInput,
) -> Result<Value, String> {
    let connection_string = match (input.connection_string, input.connection_id) {
        (Some(cs), _) if !cs.trim().is_empty() => cs,
        (_, Some(id)) => resolve_connection_string(&id)?,
        _ => return Err("Provide either a connectionString or connectionId to test.".to_string()),
    };

    state
        .sidecar
        .call(
            "connection.test",
            json!({
                "connectionString": connection_string,
                "timeoutSeconds": input.timeout_seconds.unwrap_or(15),
            }),
        )
        .await
}

#[tauri::command]
async fn execute_query(
    state: State<'_, AppState>,
    input: ExecuteQueryInput,
) -> Result<Value, String> {
    let connection_string = resolve_connection_string(&input.connection_id)?;
    state
        .sidecar
        .call(
            "query.execute",
            json!({
                "queryId": input.query_id,
                "connectionString": connection_string,
                "sql": input.sql,
                "readOnly": input.read_only,
                "commandTimeoutSeconds": input.command_timeout_seconds.unwrap_or(0),
                "maxRowsPerResultSet": input.max_rows_per_result_set.unwrap_or(100_000),
                "databaseOverride": input.database_override,
                "includeStatistics": input.include_statistics.unwrap_or(false),
                "confirmDangerousWrite": input.confirm_dangerous_write.unwrap_or(false),
                "sessionId": input.session_id,
                "usePinnedSession": input.use_pinned_session.unwrap_or(false),
            }),
        )
        .await
}

#[tauri::command]
async fn cancel_query(state: State<'_, AppState>, query_id: String) -> Result<Value, String> {
    state
        .sidecar
        .call("query.cancel", json!({ "queryId": query_id }))
        .await
}

#[tauri::command]
async fn close_session(state: State<'_, AppState>, session_id: String) -> Result<Value, String> {
    state
        .sidecar
        .call("session.close", json!({ "sessionId": session_id }))
        .await
}

#[tauri::command]
async fn disconnect_all(state: State<'_, AppState>) -> Result<Value, String> {
    state.sidecar.call("session.disconnectAll", json!({})).await
}

#[tauri::command]
async fn clear_token_cache(state: State<'_, AppState>) -> Result<Value, String> {
    state.sidecar.call("auth.clearTokenCache", json!({})).await
}

#[tauri::command]
async fn export_query_to_file(
    state: State<'_, AppState>,
    input: ExportQueryInput,
) -> Result<Value, String> {
    let connection_string = resolve_connection_string(&input.connection_id)?;
    state
        .sidecar
        .call(
            "query.exportToFile",
            json!({
                "queryId": input.query_id,
                "connectionString": connection_string,
                "sql": input.sql,
                "outputPath": input.output_path,
                "format": input.format,
                "readOnly": input.read_only,
                "commandTimeoutSeconds": input.command_timeout_seconds.unwrap_or(0),
                "databaseOverride": input.database_override,
                "confirmDangerousWrite": input.confirm_dangerous_write.unwrap_or(false),
            }),
        )
        .await
}

#[tauri::command]
async fn estimated_plan(
    state: State<'_, AppState>,
    input: EstimatedPlanInput,
) -> Result<Value, String> {
    let connection_string = resolve_connection_string(&input.connection_id)?;
    state
        .sidecar
        .call(
            "query.estimatedPlan",
            json!({
                "connectionString": connection_string,
                "sql": input.sql,
                "databaseOverride": input.database_override,
            }),
        )
        .await
}

#[tauri::command]
async fn check_query_safety(state: State<'_, AppState>, sql: String) -> Result<Value, String> {
    state
        .sidecar
        .call("query.checkSafety", json!({ "sql": sql }))
        .await
}

#[tauri::command]
async fn schema_databases(
    state: State<'_, AppState>,
    connection_id: String,
) -> Result<Value, String> {
    let connection_string = resolve_connection_string(&connection_id)?;
    state
        .sidecar
        .call(
            "schema.databases",
            json!({ "connectionString": connection_string }),
        )
        .await
}

#[tauri::command]
async fn schema_schemas(
    state: State<'_, AppState>,
    connection_id: String,
    database_override: Option<String>,
) -> Result<Value, String> {
    let connection_string = resolve_connection_string(&connection_id)?;
    state
        .sidecar
        .call(
            "schema.schemas",
            json!({
                "connectionString": connection_string,
                "databaseOverride": database_override,
            }),
        )
        .await
}

#[tauri::command]
async fn schema_objects(
    state: State<'_, AppState>,
    connection_id: String,
    schema_name: String,
    database_override: Option<String>,
) -> Result<Value, String> {
    let connection_string = resolve_connection_string(&connection_id)?;
    state
        .sidecar
        .call(
            "schema.objects",
            json!({
                "connectionString": connection_string,
                "schemaName": schema_name,
                "databaseOverride": database_override,
            }),
        )
        .await
}

#[tauri::command]
async fn schema_columns(
    state: State<'_, AppState>,
    connection_id: String,
    schema_name: String,
    object_name: String,
    database_override: Option<String>,
) -> Result<Value, String> {
    let connection_string = resolve_connection_string(&connection_id)?;
    state
        .sidecar
        .call(
            "schema.columns",
            json!({
                "connectionString": connection_string,
                "schemaName": schema_name,
                "objectName": object_name,
                "databaseOverride": database_override,
            }),
        )
        .await
}

#[tauri::command]
async fn schema_indexes(
    state: State<'_, AppState>,
    connection_id: String,
    schema_name: String,
    object_name: String,
    database_override: Option<String>,
) -> Result<Value, String> {
    let connection_string = resolve_connection_string(&connection_id)?;
    state
        .sidecar
        .call(
            "schema.indexes",
            json!({
                "connectionString": connection_string,
                "schemaName": schema_name,
                "objectName": object_name,
                "databaseOverride": database_override,
            }),
        )
        .await
}

#[tauri::command]
async fn schema_definition(
    state: State<'_, AppState>,
    connection_id: String,
    schema_name: String,
    object_name: String,
    database_override: Option<String>,
) -> Result<Value, String> {
    let connection_string = resolve_connection_string(&connection_id)?;
    state
        .sidecar
        .call(
            "schema.definition",
            json!({
                "connectionString": connection_string,
                "schemaName": schema_name,
                "objectName": object_name,
                "databaseOverride": database_override,
            }),
        )
        .await
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let sidecar = Arc::new(SidecarManager::new());
    let sidecar_for_setup = Arc::clone(&sidecar);
    let sidecar_for_exit = Arc::clone(&sidecar);

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_shell::init())
        .manage(AppState { sidecar })
        .setup(move |app| {
            #[cfg(windows)]
            if let Some(window) = app.get_webview_window("main") {
                if let Ok(hwnd) = window.hwnd() {
                    sidecar_for_setup.set_parent_hwnd(hwnd.0 as i64);
                }
            }
            #[cfg(not(windows))]
            let _ = (&app, &sidecar_for_setup);

            Ok(())
        })
        .on_window_event(move |_window, event| {
            if let tauri::WindowEvent::Destroyed = event {
                let sidecar = Arc::clone(&sidecar_for_exit);
                tauri::async_runtime::spawn(async move {
                    sidecar.shutdown().await;
                });
            }
        })
        .invoke_handler(tauri::generate_handler![
            sidecar_health,
            list_connections,
            get_connection_profile,
            parse_connection_string,
            save_connection,
            delete_connection,
            test_connection,
            execute_query,
            cancel_query,
            close_session,
            clear_token_cache,
            disconnect_all,
            export_query_to_file,
            estimated_plan,
            check_query_safety,
            schema_databases,
            schema_schemas,
            schema_objects,
            schema_columns,
            schema_indexes,
            schema_definition,
        ])
        .run(tauri::generate_context!())
        .expect("error while running LocalZeroSQL");
}

#[cfg(test)]
mod tests {
    use super::keep_connection_open;

    #[test]
    fn keeps_one_connection_unless_the_user_chose_a_minimum() {
        assert_eq!(keep_connection_open("Server=s;Database=d;"), "Server=s;Database=d;Min Pool Size=1");
        assert_eq!(keep_connection_open("Server=s"), "Server=s;Min Pool Size=1");
        assert_eq!(keep_connection_open("Server=s;Min Pool Size=4"), "Server=s;Min Pool Size=4");
    }
}
