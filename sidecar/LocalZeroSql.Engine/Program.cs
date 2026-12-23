using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json;
using Microsoft.Data.SqlClient;

namespace LocalZeroSql.Engine;

public sealed class JsonRpcRouter
{
    private readonly ISqlService _sqlService;
    private readonly ISchemaService _schemaService;
    private readonly Action? _onShutdown;

    public JsonRpcRouter(ISqlService sqlService, ISchemaService schemaService, Action? onShutdown = null)
    {
        _sqlService = sqlService;
        _schemaService = schemaService;
        _onShutdown = onShutdown;
    }

    public async Task<JsonRpcResponse?> HandleLineAsync(string rawLine, CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(rawLine))
        {
            return null;
        }

        JsonRpcRequest? request;
        try
        {
            request = JsonSerializer.Deserialize<JsonRpcRequest>(rawLine, JsonDefaults.Options);
        }
        catch (JsonException ex)
        {
            return JsonRpcResponse.Fail(null, -32700, $"Parse error: {ex.Message}");
        }

        if (request is null || request.Jsonrpc != "2.0" || string.IsNullOrWhiteSpace(request.Method))
        {
            return JsonRpcResponse.Fail(request?.Id, -32600, "Invalid Request: expected JSON-RPC 2.0 object with 'method'.");
        }

        try
        {
            object? result = request.Method switch
            {
                "health" => new HealthResult(
                    Status: "ok",
                    Runtime: RuntimeInformation.FrameworkDescription,
                    SqlClientVersion: typeof(SqlConnection).Assembly.GetName().Version?.ToString() ?? "8.0.0"),

                "connection.parse" => HandleParseConnection(request.Params),

                "connection.test" => await HandleTestConnectionAsync(request.Params, ct),

                "query.execute" => await HandleExecuteQueryAsync(request.Params, ct),

                "query.cancel" => HandleCancelQuery(request.Params),

                "query.exportToFile" => await HandleExportQueryAsync(request.Params, ct),

                "query.estimatedPlan" => await HandleEstimatedPlanAsync(request.Params, ct),

                "query.checkSafety" => HandleCheckSafety(request.Params),

                "session.close" => await HandleCloseSessionAsync(request.Params),

                "session.disconnectAll" => await _sqlService.DisconnectAllAsync(),

                "auth.clearTokenCache" => await _sqlService.ClearTokenCacheAsync(),

                "schema.databases" => await HandleGetDatabasesAsync(request.Params, ct),

                "schema.schemas" => await HandleGetSchemasAsync(request.Params, ct),

                "schema.objects" => await HandleGetObjectsAsync(request.Params, ct),

                "schema.columns" => await HandleGetColumnsAsync(request.Params, ct),

                "schema.indexes" => await HandleGetIndexesAsync(request.Params, ct),

                "schema.definition" => await HandleGetDefinitionAsync(request.Params, ct),

                "window.setParentHandle" => HandleSetParentWindow(request.Params),

                "shutdown" => HandleShutdown(),

                _ => throw new MethodNotFoundException(request.Method),
            };

            return JsonRpcResponse.Ok(request.Id, result);
        }
        catch (MethodNotFoundException ex)
        {
            return JsonRpcResponse.Fail(request.Id, -32601, $"Method not found: {ex.Method}");
        }
        catch (InvalidParamsException ex)
        {
            return JsonRpcResponse.Fail(request.Id, -32602, ex.Message);
        }
        catch (Exception ex)
        {
            return JsonRpcResponse.Fail(request.Id, -32000, ex.Message);
        }
    }

    private ParsedConnectionInfo HandleParseConnection(JsonElement? rawParams)
    {
        var p = DeserializeRequired<ParseConnectionParams>(rawParams);
        return _sqlService.ParseConnectionString(p.ConnectionString);
    }

    private Task<TestConnectionResult> HandleTestConnectionAsync(JsonElement? rawParams, CancellationToken ct)
    {
        var p = DeserializeRequired<TestConnectionParams>(rawParams);
        return _sqlService.TestConnectionAsync(p, ct);
    }

    private Task<ExecuteQueryResult> HandleExecuteQueryAsync(JsonElement? rawParams, CancellationToken ct)
    {
        var p = DeserializeRequired<ExecuteQueryParams>(rawParams);
        return _sqlService.ExecuteQueryAsync(p, ct);
    }

    private CancelQueryResult HandleCancelQuery(JsonElement? rawParams)
    {
        var p = DeserializeRequired<CancelQueryParams>(rawParams);
        return _sqlService.CancelQuery(p.QueryId);
    }

    private Task<ExportQueryResult> HandleExportQueryAsync(JsonElement? rawParams, CancellationToken ct)
    {
        var p = DeserializeRequired<ExportQueryParams>(rawParams);
        return _sqlService.ExportQueryToFileAsync(p, ct);
    }

    private Task<CloseSessionResult> HandleCloseSessionAsync(JsonElement? rawParams)
    {
        var p = DeserializeRequired<CloseSessionParams>(rawParams);
        return _sqlService.CloseSessionAsync(p.SessionId);
    }

    private Task<EstimatedPlanResult> HandleEstimatedPlanAsync(JsonElement? rawParams, CancellationToken ct)
    {
        var p = DeserializeRequired<EstimatedPlanParams>(rawParams);
        return _sqlService.GetEstimatedPlanAsync(p, ct);
    }

    private static DangerousWriteCheckResult HandleCheckSafety(JsonElement? rawParams)
    {
        var p = DeserializeRequired<SafetyCheckParams>(rawParams);
        return ReadOnlyGuard.CheckDangerousWrites(p.Sql);
    }

    private Task<List<DatabaseNode>> HandleGetDatabasesAsync(JsonElement? rawParams, CancellationToken ct)
    {
        var p = DeserializeRequired<SchemaRequestParams>(rawParams);
        return _schemaService.GetDatabasesAsync(p.ConnectionString, ct);
    }

    private Task<List<SchemaNode>> HandleGetSchemasAsync(JsonElement? rawParams, CancellationToken ct)
    {
        var p = DeserializeRequired<SchemaRequestParams>(rawParams);
        return _schemaService.GetSchemasAsync(p.ConnectionString, p.DatabaseOverride, ct);
    }

    private Task<List<SchemaObjectNode>> HandleGetObjectsAsync(JsonElement? rawParams, CancellationToken ct)
    {
        var p = DeserializeRequired<SchemaRequestParams>(rawParams);
        if (string.IsNullOrWhiteSpace(p.SchemaName))
        {
            throw new InvalidParamsException("'schemaName' is required for schema.objects.");
        }
        return _schemaService.GetObjectsAsync(p.ConnectionString, p.SchemaName, p.DatabaseOverride, ct);
    }

    private Task<List<ColumnNode>> HandleGetColumnsAsync(JsonElement? rawParams, CancellationToken ct)
    {
        var p = DeserializeRequired<SchemaRequestParams>(rawParams);
        if (string.IsNullOrWhiteSpace(p.SchemaName) || string.IsNullOrWhiteSpace(p.ObjectName))
        {
            throw new InvalidParamsException("'schemaName' and 'objectName' are required for schema.columns.");
        }
        return _schemaService.GetColumnsAsync(p.ConnectionString, p.SchemaName, p.ObjectName, p.DatabaseOverride, ct);
    }

    private Task<List<IndexNode>> HandleGetIndexesAsync(JsonElement? rawParams, CancellationToken ct)
    {
        var p = DeserializeRequired<SchemaRequestParams>(rawParams);
        if (string.IsNullOrWhiteSpace(p.SchemaName) || string.IsNullOrWhiteSpace(p.ObjectName))
        {
            throw new InvalidParamsException("'schemaName' and 'objectName' are required for schema.indexes.");
        }
        return _schemaService.GetIndexesAsync(p.ConnectionString, p.SchemaName, p.ObjectName, p.DatabaseOverride, ct);
    }

    private Task<ObjectDefinitionResult> HandleGetDefinitionAsync(JsonElement? rawParams, CancellationToken ct)
    {
        var p = DeserializeRequired<SchemaRequestParams>(rawParams);
        if (string.IsNullOrWhiteSpace(p.SchemaName) || string.IsNullOrWhiteSpace(p.ObjectName))
        {
            throw new InvalidParamsException("'schemaName' and 'objectName' are required for schema.definition.");
        }
        return _schemaService.GetObjectDefinitionAsync(p.ConnectionString, p.SchemaName, p.ObjectName, p.DatabaseOverride, ct);
    }

    private static object HandleSetParentWindow(JsonElement? rawParams)
    {
        if (!rawParams.HasValue || !rawParams.Value.TryGetProperty("hwnd", out var hwndProp) || !hwndProp.TryGetInt64(out var hwnd))
        {
            throw new InvalidParamsException("'hwnd' (int64) is required for window.setParentHandle.");
        }

        Program.UpdateParentWindowHandle(hwnd);
        return new { updated = true };
    }

    private object HandleShutdown()
    {
        _onShutdown?.Invoke();
        return new { shuttingDown = true };
    }

    private static T DeserializeRequired<T>(JsonElement? rawParams)
    {
        if (!rawParams.HasValue || rawParams.Value.ValueKind == JsonValueKind.Null)
        {
            throw new InvalidParamsException($"Missing required params for {typeof(T).Name}.");
        }

        try
        {
            var value = rawParams.Value.Deserialize<T>(JsonDefaults.Options);
            return value ?? throw new InvalidParamsException($"Invalid params for {typeof(T).Name}.");
        }
        catch (JsonException ex)
        {
            throw new InvalidParamsException($"Invalid params: {ex.Message}");
        }
    }

    private sealed class MethodNotFoundException(string method) : Exception
    {
        public string Method { get; } = method;
    }

    private sealed class InvalidParamsException(string message) : Exception(message);
}

public static class Program
{
    private static ActiveDirectoryAuthenticationProvider? _entraProvider;
    private static nint _parentHwnd;

    internal static void RegisterEntraAuthProviders(nint initialHwnd = 0)
    {
        _parentHwnd = initialHwnd;
        _entraProvider = new ActiveDirectoryAuthenticationProvider();
        if (_parentHwnd != 0)
        {
            _entraProvider.SetParentActivityOrWindowFunc(() => (object)_parentHwnd);
        }

        SqlAuthenticationMethod[] methods =
        [
            SqlAuthenticationMethod.ActiveDirectoryInteractive,
            SqlAuthenticationMethod.ActiveDirectoryDefault,
            SqlAuthenticationMethod.ActiveDirectoryServicePrincipal,
            SqlAuthenticationMethod.ActiveDirectoryManagedIdentity,
            SqlAuthenticationMethod.ActiveDirectoryIntegrated,
            SqlAuthenticationMethod.ActiveDirectoryDeviceCodeFlow,
            SqlAuthenticationMethod.ActiveDirectoryWorkloadIdentity,
        ];

        foreach (var method in methods)
        {
            SqlAuthenticationProvider.SetProvider(method, _entraProvider);
        }
    }

    internal static void UpdateParentWindowHandle(long hwnd)
    {
        _parentHwnd = (nint)hwnd;
        if (_entraProvider is null)
        {
            return;
        }

        if (_parentHwnd != 0)
        {
            _entraProvider.SetParentActivityOrWindowFunc(() => (object)_parentHwnd);
        }
        else
        {
            _entraProvider.SetParentActivityOrWindowFunc(null);
        }
    }

    public static async Task<int> Main()
    {
        Console.InputEncoding = new UTF8Encoding(encoderShouldEmitUTF8Identifier: false);
        Console.OutputEncoding = new UTF8Encoding(encoderShouldEmitUTF8Identifier: false);

        nint envHwnd = 0;
        var rawHwnd = Environment.GetEnvironmentVariable("LOCALZEROSQL_PARENT_HWND");
        if (!string.IsNullOrWhiteSpace(rawHwnd) && long.TryParse(rawHwnd, out var parsedHwnd))
        {
            envHwnd = (nint)parsedHwnd;
        }
        RegisterEntraAuthProviders(envHwnd);

        using var shutdownCts = new CancellationTokenSource();
        var writeLock = new SemaphoreSlim(1, 1);

        var sqlService = new SqlService();
        var schemaService = new SchemaService();
        var router = new JsonRpcRouter(sqlService, schemaService, () => shutdownCts.Cancel());

        var inflight = new List<Task>();
        var inflightLock = new object();

        using var reader = new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false));
        await using var writer = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false))
        {
            AutoFlush = true,
        };

        try
        {
            while (!shutdownCts.IsCancellationRequested)
            {
                var line = await reader.ReadLineAsync(shutdownCts.Token);
                if (line is null)
                {
                    break;
                }

                if (string.IsNullOrWhiteSpace(line))
                {
                    continue;
                }

                var task = Task.Run(async () =>
                {
                    var response = await router.HandleLineAsync(line, shutdownCts.Token);
                    if (response is null)
                    {
                        return;
                    }

                    var serialized = JsonSerializer.Serialize(response, JsonDefaults.Options);
                    await writeLock.WaitAsync();
                    try
                    {
                        await writer.WriteLineAsync(serialized);
                    }
                    finally
                    {
                        writeLock.Release();
                    }
                });

                lock (inflightLock)
                {
                    inflight.RemoveAll(t => t.IsCompleted);
                    inflight.Add(task);
                }
            }
        }
        catch (OperationCanceledException)
        {
            // Graceful shutdown requested via JSON-RPC "shutdown"
        }

        Task[] remaining;
        lock (inflightLock)
        {
            remaining = [.. inflight];
        }

        if (remaining.Length > 0)
        {
            try
            {
                await Task.WhenAll(remaining).WaitAsync(TimeSpan.FromSeconds(5));
            }
            catch
            {
                // Exit cleanly after grace period
            }
        }

        await sqlService.CloseAllSessionsAsync();
        return 0;
    }
}
