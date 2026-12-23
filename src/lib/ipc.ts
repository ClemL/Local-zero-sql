import { invoke } from "@tauri-apps/api/core";
import type {
  CancelQueryResult,
  ClearTokenCacheResult,
  DisconnectAllResult,
  CloseSessionResult,
  ColumnNode,
  DangerousWriteCheckResult,
  DatabaseNode,
  EstimatedPlanResult,
  ExecuteQueryResult,
  ExportQueryResult,
  IndexNode,
  ObjectDefinitionResult,
  ParsedConnectionInfo,
  SaveConnectionInput,
  SavedConnectionProfile,
  SavedConnectionSummary,
  SchemaNode,
  SchemaObjectNode,
  SidecarHealth,
  TestConnectionResult,
} from "../types";

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

function assertTauri(): void {
  if (!isTauriRuntime()) {
    throw new Error(
      "LocalZeroSQL desktop host (Tauri) is not active. Launch via `npm run tauri dev` or the installed Windows desktop app."
    );
  }
}

export async function getSidecarHealth(): Promise<SidecarHealth> {
  assertTauri();
  return invoke<SidecarHealth>("sidecar_health");
}

export async function listConnections(): Promise<SavedConnectionSummary[]> {
  assertTauri();
  return invoke<SavedConnectionSummary[]>("list_connections");
}

export async function getConnectionProfile(
  id: string
): Promise<SavedConnectionProfile | null> {
  assertTauri();
  return invoke<SavedConnectionProfile | null>("get_connection_profile", { id });
}

export async function parseConnectionString(
  connectionString: string
): Promise<ParsedConnectionInfo> {
  assertTauri();
  return invoke<ParsedConnectionInfo>("parse_connection_string", {
    connectionString,
  });
}

export async function saveConnection(
  input: SaveConnectionInput
): Promise<SavedConnectionSummary> {
  assertTauri();
  return invoke<SavedConnectionSummary>("save_connection", { input });
}

export async function deleteConnection(id: string): Promise<boolean> {
  assertTauri();
  return invoke<boolean>("delete_connection", { id });
}

export async function testConnection(params: {
  connectionId?: string;
  connectionString?: string;
  timeoutSeconds?: number;
}): Promise<TestConnectionResult> {
  assertTauri();
  return invoke<TestConnectionResult>("test_connection", { input: params });
}

export async function executeQuery(params: {
  queryId: string;
  connectionId: string;
  sql: string;
  readOnly: boolean;
  commandTimeoutSeconds?: number;
  maxRowsPerResultSet?: number;
  databaseOverride?: string | null;
  includeStatistics?: boolean;
  confirmDangerousWrite?: boolean;
  sessionId?: string | null;
  usePinnedSession?: boolean;
}): Promise<ExecuteQueryResult> {
  assertTauri();
  return invoke<ExecuteQueryResult>("execute_query", { input: params });
}

export async function cancelQuery(queryId: string): Promise<CancelQueryResult> {
  assertTauri();
  return invoke<CancelQueryResult>("cancel_query", { queryId });
}

export async function closeSession(sessionId: string): Promise<CloseSessionResult> {
  assertTauri();
  return invoke<CloseSessionResult>("close_session", { sessionId });
}

export async function disconnectAll(): Promise<DisconnectAllResult> {
  assertTauri();
  return invoke<DisconnectAllResult>("disconnect_all");
}

export async function clearTokenCache(): Promise<ClearTokenCacheResult> {
  assertTauri();
  return invoke<ClearTokenCacheResult>("clear_token_cache");
}

export async function exportQueryToFile(params: {
  queryId: string;
  connectionId: string;
  sql: string;
  outputPath: string;
  format: "csv" | "json";
  readOnly: boolean;
  commandTimeoutSeconds?: number;
  databaseOverride?: string | null;
  confirmDangerousWrite?: boolean;
}): Promise<ExportQueryResult> {
  assertTauri();
  return invoke<ExportQueryResult>("export_query_to_file", { input: params });
}

export async function fetchEstimatedPlan(params: {
  connectionId: string;
  sql: string;
  databaseOverride?: string | null;
}): Promise<EstimatedPlanResult> {
  assertTauri();
  return invoke<EstimatedPlanResult>("estimated_plan", { input: params });
}

export async function checkQuerySafety(
  sql: string
): Promise<DangerousWriteCheckResult> {
  assertTauri();
  return invoke<DangerousWriteCheckResult>("check_query_safety", { sql });
}

export async function fetchDatabases(connectionId: string): Promise<DatabaseNode[]> {
  assertTauri();
  return invoke<DatabaseNode[]>("schema_databases", { connectionId });
}

export async function fetchSchemas(
  connectionId: string,
  databaseOverride?: string | null
): Promise<SchemaNode[]> {
  assertTauri();
  return invoke<SchemaNode[]>("schema_schemas", {
    connectionId,
    databaseOverride: databaseOverride ?? null,
  });
}

export async function fetchSchemaObjects(
  connectionId: string,
  schemaName: string,
  databaseOverride?: string | null
): Promise<SchemaObjectNode[]> {
  assertTauri();
  return invoke<SchemaObjectNode[]>("schema_objects", {
    connectionId,
    schemaName,
    databaseOverride: databaseOverride ?? null,
  });
}

export async function fetchObjectColumns(
  connectionId: string,
  schemaName: string,
  objectName: string,
  databaseOverride?: string | null
): Promise<ColumnNode[]> {
  assertTauri();
  return invoke<ColumnNode[]>("schema_columns", {
    connectionId,
    schemaName,
    objectName,
    databaseOverride: databaseOverride ?? null,
  });
}

export async function fetchObjectIndexes(
  connectionId: string,
  schemaName: string,
  objectName: string,
  databaseOverride?: string | null
): Promise<IndexNode[]> {
  assertTauri();
  return invoke<IndexNode[]>("schema_indexes", {
    connectionId,
    schemaName,
    objectName,
    databaseOverride: databaseOverride ?? null,
  });
}

export async function fetchObjectDefinition(
  connectionId: string,
  schemaName: string,
  objectName: string,
  databaseOverride?: string | null
): Promise<ObjectDefinitionResult> {
  assertTauri();
  return invoke<ObjectDefinitionResult>("schema_definition", {
    connectionId,
    schemaName,
    objectName,
    databaseOverride: databaseOverride ?? null,
  });
}
