using System.Text.Json;
using System.Text.Json.Serialization;

namespace LocalZeroSql.Engine;

public static class JsonDefaults
{
    public static readonly JsonSerializerOptions Options = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        PropertyNameCaseInsensitive = true,
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
        WriteIndented = false,
    };
}

public sealed record JsonRpcRequest(
    string Jsonrpc,
    JsonElement? Id,
    string Method,
    JsonElement? Params);

public sealed record JsonRpcError(
    int Code,
    string Message,
    object? Data = null);

public sealed record JsonRpcResponse(
    string Jsonrpc,
    JsonElement? Id,
    object? Result = null,
    JsonRpcError? Error = null)
{
    public static JsonRpcResponse Ok(JsonElement? id, object? result) =>
        new("2.0", id, result, null);

    public static JsonRpcResponse Fail(JsonElement? id, int code, string message, object? data = null) =>
        new("2.0", id, null, new JsonRpcError(code, message, data));
}

public sealed record HealthResult(
    string Status,
    string Runtime,
    string SqlClientVersion);

public sealed record ParseConnectionParams(string ConnectionString);

public sealed record ParsedConnectionInfo(
    string DataSource,
    string InitialCatalog,
    string AuthMode,
    bool Encrypt,
    bool TrustServerCertificate,
    bool IsValid,
    string? ErrorMessage = null);

public sealed record TestConnectionParams(
    string ConnectionString,
    int? TimeoutSeconds = null);

public sealed record TestConnectionResult(
    bool Success,
    string? ServerVersion,
    string? Database,
    string? DataSource,
    string? AuthMode,
    long ElapsedMs,
    string? ErrorMessage = null);

public sealed record ExecuteQueryParams(
    string QueryId,
    string ConnectionString,
    string Sql,
    bool ReadOnly = false,
    int CommandTimeoutSeconds = 0,
    int MaxRowsPerResultSet = 100_000,
    string? DatabaseOverride = null,
    bool IncludeStatistics = false,
    bool ConfirmDangerousWrite = false,
    string? SessionId = null,
    bool UsePinnedSession = false);

public sealed record ResultColumn(
    string Name,
    string DataTypeName,
    bool IsNullable);

public sealed record ResultSetPayload(
    int BatchIndex,
    int ResultSetIndex,
    List<ResultColumn> Columns,
    List<object?[]> Rows,
    bool Truncated,
    int TotalRowsRead);

public sealed record QueryMessage(
    string Severity,
    string Text,
    int? Number = null,
    int? State = null,
    int? LineNumber = null,
    string? Source = null,
    DateTimeOffset? Timestamp = null,
    int? AfterResultSets = null);

public sealed record ExecuteQueryResult(
    string QueryId,
    List<ResultSetPayload> ResultSets,
    List<QueryMessage> Messages,
    long ElapsedMs,
    int TotalRowsAffected,
    bool Cancelled,
    bool BlockedByReadOnlyGuard = false,
    string? GuardReason = null,
    bool RequiresDangerousWriteConfirmation = false,
    string? DangerousWriteWarning = null,
    int OpenTransactionCount = 0);

public sealed record CancelQueryParams(string QueryId);

public sealed record CancelQueryResult(
    string QueryId,
    bool Found,
    bool Cancelled);

public sealed record CloseSessionParams(string SessionId);

public sealed record CloseSessionResult(
    string SessionId,
    bool Closed);

public sealed record DisconnectAllResult(
    int CancelledQueries,
    int ClosedSessions);

public sealed record ClearTokenCacheResult(
    int SignedOutAccounts,
    IReadOnlyList<string> ClosedSessionIds,
    string? Warning = null);

public sealed record ExportQueryParams(
    string QueryId,
    string ConnectionString,
    string Sql,
    string OutputPath,
    string Format,
    bool ReadOnly = false,
    int CommandTimeoutSeconds = 0,
    string? DatabaseOverride = null,
    bool ConfirmDangerousWrite = false);

public sealed record ExportQueryResult(
    string QueryId,
    bool Success,
    string OutputPath,
    string Format,
    long RowsExported,
    long ElapsedMs,
    bool Cancelled = false,
    bool BlockedByReadOnlyGuard = false,
    string? GuardReason = null,
    bool RequiresDangerousWriteConfirmation = false,
    string? DangerousWriteWarning = null,
    string? ErrorMessage = null);

public sealed record EstimatedPlanParams(
    string ConnectionString,
    string Sql,
    string? DatabaseOverride = null);

public sealed record PlanStatementSummary(
    string StatementText,
    string? StatementType,
    double? EstimatedSubtreeCost,
    double? EstimatedRows,
    bool HasMissingIndex);

public sealed record EstimatedPlanResult(
    bool Success,
    List<string> PlanXmls,
    List<PlanStatementSummary> Statements,
    List<QueryMessage> Messages,
    long ElapsedMs,
    string? ErrorMessage = null);

public sealed record SafetyCheckParams(string Sql);

public sealed record SchemaRequestParams(
    string ConnectionString,
    string? SchemaName = null,
    string? ObjectName = null,
    string? DatabaseOverride = null);

public sealed record DatabaseNode(
    string Name,
    string StateDesc);

public sealed record SchemaNode(
    string Name,
    int TableCount,
    int ViewCount,
    int ProcedureCount = 0,
    int FunctionCount = 0);

public sealed record SchemaObjectNode(
    string Schema,
    string Name,
    string ObjectType,
    long? RowCount = null);

public sealed record ColumnNode(
    string Name,
    string DataType,
    int? MaxLength,
    int? Precision,
    int? Scale,
    bool IsNullable,
    bool IsPrimaryKey,
    bool IsIdentity);

public sealed record IndexNode(
    string Name,
    string IndexType,
    bool IsPrimaryKey,
    bool IsUnique,
    List<string> Columns);

public sealed record ObjectDefinitionResult(
    string Schema,
    string Name,
    string ObjectType,
    string Definition);

public sealed record ReadOnlyCheckResult(
    bool IsAllowed,
    string? BlockedKeyword = null,
    string? Reason = null);

public sealed record DangerousWriteCheckResult(
    bool IsDangerous,
    string? StatementType = null,
    string? Reason = null);

public sealed record SqlBatch(
    int Index,
    string Sql,
    int StartLine,
    int RepeatCount = 1);
