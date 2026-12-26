export type EnvironmentKind = "dev" | "staging" | "prod";

export interface SavedConnectionSummary {
  id: string;
  name: string;
  environment: EnvironmentKind;
  readOnly: boolean;
  /** Far from this PC: keep a connection open, remember Object Explorer, load fewer rows. */
  distant: boolean;
  dataSource: string;
  initialCatalog: string;
  authMode: string;
}

export interface SavedConnectionProfile extends SavedConnectionSummary {
  connectionString: string;
}

export interface SaveConnectionInput {
  id?: string;
  name: string;
  environment: EnvironmentKind;
  readOnly: boolean;
  /** Far from this PC: keep a connection open, remember Object Explorer, load fewer rows. */
  distant: boolean;
  connectionString: string;
}

export interface ParsedConnectionInfo {
  dataSource: string;
  initialCatalog: string;
  authMode: string;
  encrypt: boolean;
  trustServerCertificate: boolean;
  isValid: boolean;
  errorMessage?: string | null;
}

export interface TestConnectionResult {
  success: boolean;
  serverVersion?: string | null;
  database?: string | null;
  dataSource?: string | null;
  authMode?: string | null;
  elapsedMs: number;
  errorMessage?: string | null;
}

export interface SidecarHealth {
  status: string;
  runtime: string;
  sqlClientVersion: string;
}

export interface ResultColumn {
  name: string;
  dataTypeName: string;
  isNullable: boolean;
}

export interface ResultSetPayload {
  batchIndex: number;
  resultSetIndex: number;
  columns: ResultColumn[];
  rows: (string | number | boolean | null)[][];
  truncated: boolean;
  totalRowsRead: number;
}

export interface QueryMessage {
  severity: "info" | "warning" | "error";
  text: string;
  number?: number | null;
  state?: number | null;
  lineNumber?: number | null;
  source?: string | null;
  timestamp?: string | null;
  /** How many result sets had started when the server sent this. */
  afterResultSets?: number | null;
}

export interface ExecuteQueryResult {
  queryId: string;
  resultSets: ResultSetPayload[];
  messages: QueryMessage[];
  elapsedMs: number;
  totalRowsAffected: number;
  cancelled: boolean;
  blockedByReadOnlyGuard?: boolean;
  guardReason?: string | null;
  requiresDangerousWriteConfirmation?: boolean;
  dangerousWriteWarning?: string | null;
  openTransactionCount?: number;
}

export interface CancelQueryResult {
  queryId: string;
  found: boolean;
  cancelled: boolean;
}

export interface PlanStatementSummary {
  statementText: string;
  statementType?: string | null;
  estimatedSubtreeCost?: number | null;
  estimatedRows?: number | null;
  hasMissingIndex: boolean;
}

export interface EstimatedPlanResult {
  success: boolean;
  planXmls: string[];
  statements: PlanStatementSummary[];
  messages: QueryMessage[];
  elapsedMs: number;
  errorMessage?: string | null;
}

export interface DangerousWriteCheckResult {
  isDangerous: boolean;
  statementType?: string | null;
  reason?: string | null;
}

export interface DatabaseNode {
  name: string;
  stateDesc: string;
}

export interface SchemaNode {
  name: string;
  tableCount: number;
  viewCount: number;
  procedureCount?: number;
  functionCount?: number;
}

export type SchemaObjectKind = "TABLE" | "VIEW" | "PROCEDURE" | "FUNCTION";

export interface SchemaObjectNode {
  schema: string;
  name: string;
  objectType: SchemaObjectKind;
  rowCount?: number | null;
}

export interface ColumnNode {
  name: string;
  dataType: string;
  maxLength?: number | null;
  precision?: number | null;
  scale?: number | null;
  isNullable: boolean;
  isPrimaryKey: boolean;
  isIdentity: boolean;
}

export interface IndexNode {
  name: string;
  indexType: string;
  isPrimaryKey: boolean;
  isUnique: boolean;
  columns: string[];
}

export interface ObjectDefinitionResult {
  schema: string;
  name: string;
  objectType: string;
  definition: string;
}

export interface QueryHistoryEntry {
  id: string;
  timestamp: string;
  connectionId: string;
  connectionName: string;
  environment: EnvironmentKind;
  database: string;
  sql: string;
  elapsedMs: number;
  rowCount: number;
  status: "ok" | "error" | "blocked" | "cancelled";
}

export interface SchemaAutocompleteSnapshot {
  schemas: string[];
  objects: { schema: string; name: string; objectType: SchemaObjectKind }[];
  columnsByObject: Record<string, { name: string; dataType: string }[]>;
}

export type { ThemeId as ThemeMode, ShownTheme } from "./lib/display";

export interface CloseSessionResult {
  sessionId: string;
  closed: boolean;
}

export interface DisconnectAllResult {
  cancelledQueries: number;
  closedSessions: number;
}

export interface ClearTokenCacheResult {
  signedOutAccounts: number;
  closedSessionIds: string[];
  warning?: string | null;
}

export interface ExportQueryResult {
  queryId: string;
  success: boolean;
  outputPath: string;
  format: "csv" | "json";
  rowsExported: number;
  elapsedMs: number;
  cancelled?: boolean;
  blockedByReadOnlyGuard?: boolean;
  guardReason?: string | null;
  requiresDangerousWriteConfirmation?: boolean;
  dangerousWriteWarning?: string | null;
  errorMessage?: string | null;
}

export interface QueryTab {
  id: string;
  title: string;
  sql: string;
  savedSql: string;
  filePath: string | null;
  connectionId: string | null;
  databaseOverride: string | null;
  readOnlyOverride: boolean | null; // null = inherit from connection
  usePinnedSession: boolean;
  openTransactionCount: number;
  includeStatistics: boolean;
  commandTimeoutSeconds: number;
  maxRowsPerResultSet: number | null; // null = default for the connection
  isRunning: boolean;
  runningStartedAt: number | null;
  activeQueryId: string | null;
  lastResult: ExecuteQueryResult | null;
  /** What produced lastResult: the selection, or the whole text. */
  lastRunSql: string | null;
  lastPlan: EstimatedPlanResult | null;
  lastError: string | null;
}
