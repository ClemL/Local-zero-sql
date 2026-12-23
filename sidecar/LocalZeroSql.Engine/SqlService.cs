using System.Collections.Concurrent;
using System.Data;
using System.Data.Common;
using System.Diagnostics;
using System.Globalization;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Xml.Linq;
using Microsoft.Data.SqlClient;

namespace LocalZeroSql.Engine;

public interface ISqlService
{
    ParsedConnectionInfo ParseConnectionString(string connectionString);
    Task<TestConnectionResult> TestConnectionAsync(TestConnectionParams request, CancellationToken ct = default);
    Task<ExecuteQueryResult> ExecuteQueryAsync(ExecuteQueryParams request, CancellationToken ct = default);
    Task<ExportQueryResult> ExportQueryToFileAsync(ExportQueryParams request, CancellationToken ct = default);
    Task<EstimatedPlanResult> GetEstimatedPlanAsync(EstimatedPlanParams request, CancellationToken ct = default);
    Task<CloseSessionResult> CloseSessionAsync(string sessionId);
    Task CloseAllSessionsAsync();
    Task<DisconnectAllResult> DisconnectAllAsync();
    Task<ClearTokenCacheResult> ClearTokenCacheAsync();
    CancelQueryResult CancelQuery(string queryId);
    IReadOnlyList<SqlBatch> SplitBatches(string sql);
}

public sealed class SqlService : ISqlService
{
    private const int MaxGoRepeatCount = 1000;
    private static readonly Regex GoLineRegex = new(
        @"^\s*GO(?:\s+(?<count>\d+))?\s*(?:--.*|/\*.*\*/\s*)?$",
        RegexOptions.IgnoreCase | RegexOptions.Compiled);

    private sealed class ActiveQueryContext
    {
        public CancellationTokenSource Cts { get; }
        public SqlCommand? CurrentCommand { get; set; }

        public ActiveQueryContext(CancellationTokenSource cts) => Cts = cts;
    }

    private sealed class PinnedSession
    {
        public SemaphoreSlim Gate { get; } = new(1, 1);
        public SqlConnection? Connection { get; set; }
        public string NormalizedConnectionString { get; set; } = string.Empty;
        public bool StatisticsOn { get; set; }
    }

    private readonly ConcurrentDictionary<string, ActiveQueryContext> _activeQueries = new();
    private readonly ConcurrentDictionary<string, PinnedSession> _pinnedSessions = new();

    public ParsedConnectionInfo ParseConnectionString(string connectionString)
    {
        if (string.IsNullOrWhiteSpace(connectionString))
        {
            return new ParsedConnectionInfo("", "", "Unknown", true, false, false, "Connection string is empty.");
        }

        try
        {
            var builder = new SqlConnectionStringBuilder(connectionString);
            var authMode = DescribeAuthMode(builder);
            var encrypt = builder.Encrypt != SqlConnectionEncryptOption.Optional;

            return new ParsedConnectionInfo(
                DataSource: builder.DataSource ?? string.Empty,
                InitialCatalog: builder.InitialCatalog ?? string.Empty,
                AuthMode: authMode,
                Encrypt: encrypt,
                TrustServerCertificate: builder.TrustServerCertificate,
                IsValid: !string.IsNullOrWhiteSpace(builder.DataSource),
                ErrorMessage: string.IsNullOrWhiteSpace(builder.DataSource)
                    ? "Connection string must specify a Server / Data Source."
                    : null);
        }
        catch (Exception ex)
        {
            return new ParsedConnectionInfo(
                DataSource: string.Empty,
                InitialCatalog: string.Empty,
                AuthMode: "Unknown",
                Encrypt: true,
                TrustServerCertificate: false,
                IsValid: false,
                ErrorMessage: ex.Message);
        }
    }

    public static string NormalizeConnectionString(
        string connectionString,
        int? connectTimeoutOverride = null,
        string? databaseOverride = null)
    {
        var builder = new SqlConnectionStringBuilder(connectionString);

        if (string.IsNullOrWhiteSpace(builder.ApplicationName) ||
            builder.ApplicationName.Equals("Core Microsoft SqlClient Data Provider", StringComparison.OrdinalIgnoreCase))
        {
            builder.ApplicationName = "LocalZeroSQL";
        }

        if (connectTimeoutOverride.HasValue && connectTimeoutOverride.Value > 0)
        {
            builder.ConnectTimeout = connectTimeoutOverride.Value;
        }

        if (!string.IsNullOrWhiteSpace(databaseOverride))
        {
            builder.InitialCatalog = databaseOverride.Trim();
        }

        return builder.ConnectionString;
    }

    public static string DescribeAuthMode(SqlConnectionStringBuilder builder)
    {
        if (builder.Authentication != SqlAuthenticationMethod.NotSpecified)
        {
            return builder.Authentication switch
            {
                SqlAuthenticationMethod.ActiveDirectoryInteractive => "Entra ID (Interactive / WAM)",
                SqlAuthenticationMethod.ActiveDirectoryDefault => "Entra ID (Default)",
                SqlAuthenticationMethod.ActiveDirectoryServicePrincipal => "Entra ID (Service Principal)",
                SqlAuthenticationMethod.ActiveDirectoryManagedIdentity => "Entra ID (Managed Identity)",
                SqlAuthenticationMethod.ActiveDirectoryMSI => "Entra ID (Managed Identity)",
                SqlAuthenticationMethod.ActiveDirectoryIntegrated => "Entra ID (Integrated)",
#pragma warning disable CS0618
                SqlAuthenticationMethod.ActiveDirectoryPassword => "Entra ID (Password)",
#pragma warning restore CS0618
                SqlAuthenticationMethod.ActiveDirectoryDeviceCodeFlow => "Entra ID (Device Code)",
                SqlAuthenticationMethod.ActiveDirectoryWorkloadIdentity => "Entra ID (Workload Identity)",
                SqlAuthenticationMethod.SqlPassword => "SQL Server Authentication",
                _ => builder.Authentication.ToString(),
            };
        }

        if (builder.IntegratedSecurity)
        {
            return "Windows Integrated";
        }

        if (!string.IsNullOrWhiteSpace(builder.UserID))
        {
            return "SQL Server Authentication";
        }

        return "Windows Integrated";
    }

    public async Task<TestConnectionResult> TestConnectionAsync(TestConnectionParams request, CancellationToken ct = default)
    {
        var sw = Stopwatch.StartNew();
        try
        {
            var parsed = ParseConnectionString(request.ConnectionString);
            if (!parsed.IsValid)
            {
                return new TestConnectionResult(false, null, null, null, parsed.AuthMode, sw.ElapsedMilliseconds, parsed.ErrorMessage);
            }

            var normalized = NormalizeConnectionString(request.ConnectionString, request.TimeoutSeconds ?? 15);
            await using var conn = new SqlConnection(normalized);
            await conn.OpenAsync(ct);

            sw.Stop();
            return new TestConnectionResult(
                Success: true,
                ServerVersion: conn.ServerVersion,
                Database: conn.Database,
                DataSource: conn.DataSource,
                AuthMode: parsed.AuthMode,
                ElapsedMs: sw.ElapsedMilliseconds);
        }
        catch (Exception ex)
        {
            sw.Stop();
            return new TestConnectionResult(
                Success: false,
                ServerVersion: null,
                Database: null,
                DataSource: null,
                AuthMode: null,
                ElapsedMs: sw.ElapsedMilliseconds,
                ErrorMessage: FormatExceptionMessage(ex));
        }
    }

    public IReadOnlyList<SqlBatch> SplitBatches(string sql)
    {
        var batches = new List<SqlBatch>();
        if (string.IsNullOrWhiteSpace(sql))
        {
            return batches;
        }

        var normalized = sql.Replace("\r\n", "\n").Replace('\r', '\n');
        var lines = normalized.Split('\n');

        var current = new StringBuilder();
        var batchStartLine = 1;
        var batchIndex = 0;

        var inString = false;
        var blockCommentDepth = 0;

        for (var lineIdx = 0; lineIdx < lines.Length; lineIdx++)
        {
            var line = lines[lineIdx];
            var lineNumber = lineIdx + 1;

            if (!inString && blockCommentDepth == 0)
            {
                var match = GoLineRegex.Match(line);
                if (match.Success)
                {
                    var repeatCount = 1;
                    if (match.Groups["count"].Success &&
                        int.TryParse(match.Groups["count"].Value, NumberStyles.None, CultureInfo.InvariantCulture, out var parsedCount))
                    {
                        repeatCount = Math.Clamp(parsedCount, 1, MaxGoRepeatCount);
                    }

                    FlushBatch(batches, current, ref batchIndex, batchStartLine, repeatCount);
                    batchStartLine = lineNumber + 1;
                    continue;
                }
            }

            if (current.Length == 0)
            {
                batchStartLine = lineNumber;
            }
            else
            {
                current.Append('\n');
            }

            current.Append(line);
            UpdateLexerStateForLine(line, ref inString, ref blockCommentDepth);
        }

        FlushBatch(batches, current, ref batchIndex, batchStartLine, 1);
        return batches;
    }

    private static void FlushBatch(
        List<SqlBatch> batches,
        StringBuilder current,
        ref int batchIndex,
        int startLine,
        int repeatCount)
    {
        var text = current.ToString();
        current.Clear();
        if (string.IsNullOrWhiteSpace(text))
        {
            return;
        }

        batches.Add(new SqlBatch(batchIndex++, text, startLine, repeatCount));
    }

    private static void UpdateLexerStateForLine(string line, ref bool inString, ref int blockCommentDepth)
    {
        var i = 0;
        var len = line.Length;

        while (i < len)
        {
            var c = line[i];

            if (inString)
            {
                if (c == '\'')
                {
                    if (i + 1 < len && line[i + 1] == '\'')
                    {
                        i += 2;
                        continue;
                    }
                    inString = false;
                }
                i++;
                continue;
            }

            if (blockCommentDepth > 0)
            {
                if (c == '/' && i + 1 < len && line[i + 1] == '*')
                {
                    blockCommentDepth++;
                    i += 2;
                    continue;
                }
                if (c == '*' && i + 1 < len && line[i + 1] == '/')
                {
                    blockCommentDepth--;
                    i += 2;
                    continue;
                }
                i++;
                continue;
            }

            if (c == '-' && i + 1 < len && line[i + 1] == '-')
            {
                return;
            }

            if (c == '/' && i + 1 < len && line[i + 1] == '*')
            {
                blockCommentDepth = 1;
                i += 2;
                continue;
            }

            if (c == '\'')
            {
                inString = true;
                i++;
                continue;
            }

            i++;
        }
    }

    public async Task<CloseSessionResult> CloseSessionAsync(string sessionId)
    {
        if (string.IsNullOrWhiteSpace(sessionId) || !_pinnedSessions.TryRemove(sessionId, out var session))
        {
            return new CloseSessionResult(sessionId, Closed: false);
        }

        await session.Gate.WaitAsync();
        try
        {
            if (session.Connection is not null)
            {
                await session.Connection.DisposeAsync();
                session.Connection = null;
            }
        }
        finally
        {
            session.Gate.Release();
            session.Gate.Dispose();
        }

        return new CloseSessionResult(sessionId, Closed: true);
    }

    public async Task CloseAllSessionsAsync()
    {
        var ids = _pinnedSessions.Keys.ToList();
        foreach (var id in ids)
        {
            await CloseSessionAsync(id);
        }
    }

    /// <summary>
    /// Leaves no connection to any server: cancels running queries, closes pinned sessions, which rolls back
    /// their open transactions, and empties the pools.
    /// </summary>
    public async Task<DisconnectAllResult> DisconnectAllAsync()
    {
        var cancelled = _activeQueries.Keys.Count(id => CancelQuery(id).Cancelled);
        var pinned = _pinnedSessions.Count;
        await CloseAllSessionsAsync();
        SqlConnection.ClearAllPools();
        return new DisconnectAllResult(cancelled, pinned);
    }

    /// <summary>
    /// Forgets Entra ID tokens and every connection opened with one: a connection keeps the permissions of the
    /// token it signed in with, whether it is pooled or pinned to a tab.
    /// </summary>
    public async Task<ClearTokenCacheResult> ClearTokenCacheAsync()
    {
        if (!_activeQueries.IsEmpty)
        {
            throw new InvalidOperationException("A query is still running. Cancel it or let it finish, then clear the token cache.");
        }

        var closed = new List<string>();
        foreach (var (id, session) in _pinnedSessions)
        {
            if (UsesEntraAuthentication(session.NormalizedConnectionString) && (await CloseSessionAsync(id)).Closed)
            {
                closed.Add(id);
            }
        }

        // Tokens before pools: a connection opened in between must not put the old token into a new pool.
        var (signedOut, warning) = await EntraTokenCache.ClearAsync();
        SqlConnection.ClearAllPools();

        return new ClearTokenCacheResult(signedOut, closed, warning);
    }

    public static bool UsesEntraAuthentication(string connectionString) =>
        new SqlConnectionStringBuilder(connectionString).Authentication
            is not (SqlAuthenticationMethod.NotSpecified or SqlAuthenticationMethod.SqlPassword);

    public async Task<ExecuteQueryResult> ExecuteQueryAsync(ExecuteQueryParams request, CancellationToken ct = default)
    {
        var sw = Stopwatch.StartNew();
        var resultSets = new List<ResultSetPayload>();
        var messages = new List<QueryMessage>();
        var totalRowsAffected = 0;

        var batches = SplitBatches(request.Sql);
        if (batches.Count == 0)
        {
            messages.Add(new QueryMessage("info", "Command(s) completed successfully (empty batch).", Timestamp: DateTimeOffset.UtcNow));
            return new ExecuteQueryResult(request.QueryId, resultSets, messages, sw.ElapsedMilliseconds, 0, false);
        }

        if (request.ReadOnly)
        {
            foreach (var batch in batches)
            {
                var check = ReadOnlyGuard.Check(batch.Sql);
                if (!check.IsAllowed)
                {
                    messages.Add(new QueryMessage(
                        Severity: "error",
                        Text: check.Reason ?? "Query blocked by Read-Only guard.",
                        LineNumber: batch.StartLine,
                        Source: "ReadOnlyGuard",
                        Timestamp: DateTimeOffset.UtcNow));
                    return new ExecuteQueryResult(
                        QueryId: request.QueryId,
                        ResultSets: resultSets,
                        Messages: messages,
                        ElapsedMs: sw.ElapsedMilliseconds,
                        TotalRowsAffected: 0,
                        Cancelled: false,
                        BlockedByReadOnlyGuard: true,
                        GuardReason: check.Reason);
                }
            }
        }
        else if (!request.ConfirmDangerousWrite)
        {
            foreach (var batch in batches)
            {
                var danger = ReadOnlyGuard.CheckDangerousWrites(batch.Sql);
                if (danger.IsDangerous)
                {
                    messages.Add(new QueryMessage(
                        Severity: "warning",
                        Text: danger.Reason ?? "Dangerous write statement detected without a WHERE clause.",
                        LineNumber: batch.StartLine,
                        Source: "WriteSafetyGuard",
                        Timestamp: DateTimeOffset.UtcNow));
                    return new ExecuteQueryResult(
                        QueryId: request.QueryId,
                        ResultSets: resultSets,
                        Messages: messages,
                        ElapsedMs: sw.ElapsedMilliseconds,
                        TotalRowsAffected: 0,
                        Cancelled: false,
                        RequiresDangerousWriteConfirmation: true,
                        DangerousWriteWarning: danger.Reason);
                }
            }
        }

        using var linkedCts = CancellationTokenSource.CreateLinkedTokenSource(ct);
        var queryContext = new ActiveQueryContext(linkedCts);
        var queryId = string.IsNullOrWhiteSpace(request.QueryId) ? Guid.NewGuid().ToString("N") : request.QueryId;
        _activeQueries[queryId] = queryContext;

        var maxRows = request.MaxRowsPerResultSet > 0 ? request.MaxRowsPerResultSet : 100_000;
        var cancelled = false;
        var openTranCount = 0;

        var usePinned = request.UsePinnedSession && !string.IsNullOrWhiteSpace(request.SessionId);
        PinnedSession? pinnedSession = null;
        SqlConnection? ownedConn = null;
        SqlInfoMessageEventHandler? infoHandler = null;
        SqlConnection? activeConn = null;

        // Counted from a result set's first row, because the server's messages about it can arrive while it is read
        var startedResultSets = 0;
        void AddMessage(QueryMessage message) =>
            messages.Add(message with { AfterResultSets = startedResultSets });

        try
        {
            var normalized = NormalizeConnectionString(request.ConnectionString, databaseOverride: request.DatabaseOverride);

            if (usePinned)
            {
                pinnedSession = _pinnedSessions.GetOrAdd(request.SessionId!, _ => new PinnedSession());
                await pinnedSession.Gate.WaitAsync(linkedCts.Token);

                if (pinnedSession.Connection is null ||
                    pinnedSession.Connection.State != ConnectionState.Open ||
                    !string.Equals(pinnedSession.NormalizedConnectionString, normalized, StringComparison.Ordinal))
                {
                    if (pinnedSession.Connection is not null)
                    {
                        await pinnedSession.Connection.DisposeAsync();
                        pinnedSession.Connection = null;
                    }

                    var fresh = new SqlConnection(normalized);
                    await fresh.OpenAsync(linkedCts.Token);
                    pinnedSession.Connection = fresh;
                    pinnedSession.StatisticsOn = false;
                    pinnedSession.NormalizedConnectionString = normalized;
                }

                activeConn = pinnedSession.Connection;
            }
            else
            {
                ownedConn = new SqlConnection(normalized);
                await ownedConn.OpenAsync(linkedCts.Token);
                activeConn = ownedConn;
            }

            activeConn.FireInfoMessageEventOnUserErrors = false;
            infoHandler = (_, args) =>
            {
                foreach (SqlError err in args.Errors)
                {
                    var severity = err.Class > 10 ? "error" : "info";
                    AddMessage(new QueryMessage(
                        Severity: severity,
                        Text: err.Message,
                        Number: err.Number,
                        State: err.State,
                        LineNumber: err.LineNumber,
                        Source: err.Source,
                        Timestamp: DateTimeOffset.UtcNow));
                }
            };
            activeConn.InfoMessage += infoHandler;

            // Only when it changes, because it costs a round trip. A pooled connection always starts with it off.
            if (request.IncludeStatistics != (pinnedSession?.StatisticsOn ?? false))
            {
                await using var statsCmd = activeConn.CreateCommand();
                statsCmd.CommandText = request.IncludeStatistics
                    ? "SET STATISTICS IO ON; SET STATISTICS TIME ON;"
                    : "SET STATISTICS IO OFF; SET STATISTICS TIME OFF;";
                await statsCmd.ExecuteNonQueryAsync(linkedCts.Token);
                if (pinnedSession is not null)
                {
                    pinnedSession.StatisticsOn = request.IncludeStatistics;
                }
            }

            var globalResultSetIndex = 0;

            foreach (var batch in batches)
            {
                var isSingleSelect = SingleSelect.Is(batch.Sql);

                for (var iteration = 0; iteration < batch.RepeatCount; iteration++)
                {
                    linkedCts.Token.ThrowIfCancellationRequested();

                    await using var cmd = activeConn.CreateCommand();
                    cmd.CommandText = batch.Sql;
                    cmd.CommandTimeout = Math.Max(0, request.CommandTimeoutSeconds);
                    queryContext.CurrentCommand = cmd;

                    try
                    {
                        await using var reader = await cmd.ExecuteReaderAsync(linkedCts.Token);

                        do
                        {
                            if (reader.FieldCount > 0)
                            {
                                startedResultSets++;
                                var columns = new List<ResultColumn>(reader.FieldCount);
                                var schemaTable = reader.CanGetColumnSchema()
                                    ? await reader.GetColumnSchemaAsync(linkedCts.Token)
                                    : null;

                                for (var colIdx = 0; colIdx < reader.FieldCount; colIdx++)
                                {
                                    var colName = reader.GetName(colIdx);
                                    var typeName = reader.GetDataTypeName(colIdx);
                                    var isNullable = schemaTable != null && colIdx < schemaTable.Count
                                        ? schemaTable[colIdx].AllowDBNull ?? true
                                        : true;

                                    columns.Add(new ResultColumn(
                                        string.IsNullOrEmpty(colName) ? "(No column name)" : colName,
                                        typeName,
                                        isNullable));
                                }

                                var rows = new List<object?[]>();
                                var totalRead = 0;
                                var truncated = false;

                                while (await reader.ReadAsync(linkedCts.Token))
                                {
                                    totalRead++;
                                    if (rows.Count < maxRows)
                                    {
                                        var values = new object?[reader.FieldCount];
                                        for (var colIdx = 0; colIdx < reader.FieldCount; colIdx++)
                                        {
                                            values[colIdx] = ConvertCellValue(reader.GetValue(colIdx));
                                        }
                                        rows.Add(values);
                                    }
                                    else
                                    {
                                        truncated = true;
                                        break;
                                    }
                                }

                                resultSets.Add(new ResultSetPayload(
                                    BatchIndex: batch.Index,
                                    ResultSetIndex: globalResultSetIndex++,
                                    Columns: columns,
                                    Rows: rows,
                                    Truncated: truncated,
                                    TotalRowsRead: totalRead));

                                if (truncated)
                                {
                                    AddMessage(new QueryMessage(
                                        Severity: "warning",
                                        Text: $"Result set #{globalResultSetIndex} shows the first {maxRows:N0} rows (Max Rows).",
                                        Timestamp: DateTimeOffset.UtcNow));

                                    // Otherwise let the server finish, so that later statements in the batch run
                                    if (isSingleSelect)
                                    {
                                        cmd.Cancel();
                                        break;
                                    }
                                }
                                else
                                {
                                    AddMessage(new QueryMessage(
                                        Severity: "info",
                                        Text: $"({totalRead} row(s) returned)",
                                        Timestamp: DateTimeOffset.UtcNow));
                                }
                            }
                            else if (reader.RecordsAffected >= 0)
                            {
                                totalRowsAffected += reader.RecordsAffected;
                                AddMessage(new QueryMessage(
                                    Severity: "info",
                                    Text: $"({reader.RecordsAffected} row(s) affected)",
                                    Timestamp: DateTimeOffset.UtcNow));
                            }
                        }
                        while (await reader.NextResultAsync(linkedCts.Token));
                    }
                    catch (SqlException sqlEx) when (linkedCts.IsCancellationRequested || sqlEx.Number == 0 && sqlEx.Message.Contains("Operation cancelled by user", StringComparison.OrdinalIgnoreCase))
                    {
                        cancelled = true;
                        AddMessage(new QueryMessage(
                            Severity: "warning",
                            Text: "Query was cancelled by user.",
                            Timestamp: DateTimeOffset.UtcNow));
                        break;
                    }
                    catch (SqlException sqlEx)
                    {
                        foreach (SqlError err in sqlEx.Errors)
                        {
                            AddMessage(new QueryMessage(
                                Severity: "error",
                                Text: $"Msg {err.Number}, Level {err.Class}, State {err.State}, Line {batch.StartLine + Math.Max(0, err.LineNumber - 1)}: {err.Message}",
                                Number: err.Number,
                                State: err.State,
                                LineNumber: batch.StartLine + Math.Max(0, err.LineNumber - 1),
                                Source: err.Source,
                                Timestamp: DateTimeOffset.UtcNow));
                        }
                    }
                    finally
                    {
                        queryContext.CurrentCommand = null;

                        // An error or cancel part way through a result set discards it
                        if (startedResultSets > resultSets.Count)
                        {
                            startedResultSets = resultSets.Count;
                            for (var i = 0; i < messages.Count; i++)
                            {
                                if (messages[i].AfterResultSets > startedResultSets)
                                {
                                    messages[i] = messages[i] with { AfterResultSets = startedResultSets };
                                }
                            }
                        }
                    }

                    if (cancelled)
                    {
                        break;
                    }
                }

                if (cancelled)
                {
                    break;
                }
            }

            // Query @@TRANCOUNT for pinned sessions so the UI can prominently warn about open transactions
            if (usePinned && activeConn.State == ConnectionState.Open && !cancelled &&
                OpenTransactionProbe.MayHaveOpenTransaction(activeConn))
            {
                try
                {
                    await using var tranCmd = activeConn.CreateCommand();
                    tranCmd.CommandText = "SELECT @@TRANCOUNT;";
                    tranCmd.CommandTimeout = 5;
                    var rawCount = await tranCmd.ExecuteScalarAsync(CancellationToken.None);
                    if (rawCount is not null and not DBNull)
                    {
                        openTranCount = Convert.ToInt32(rawCount, CultureInfo.InvariantCulture);
                    }
                }
                catch
                {
                    // Best-effort transaction check
                }
            }

            if (!cancelled && messages.All(m => m.Severity != "error"))
            {
                AddMessage(new QueryMessage(
                    Severity: "info",
                    Text: $"Completion time: {DateTimeOffset.Now:yyyy-MM-dd HH:mm:ss.fff zzz}",
                    Timestamp: DateTimeOffset.UtcNow));
            }
        }
        catch (OperationCanceledException)
        {
            cancelled = true;
            AddMessage(new QueryMessage(
                Severity: "warning",
                Text: "Query was cancelled by user.",
                Timestamp: DateTimeOffset.UtcNow));
        }
        catch (Exception ex)
        {
            AddMessage(new QueryMessage(
                Severity: "error",
                Text: FormatExceptionMessage(ex),
                Timestamp: DateTimeOffset.UtcNow));
        }
        finally
        {
            if (activeConn is not null && infoHandler is not null)
            {
                activeConn.InfoMessage -= infoHandler;
            }
            if (ownedConn is not null)
            {
                await ownedConn.DisposeAsync();
            }
            if (pinnedSession is not null)
            {
                pinnedSession.Gate.Release();
            }
            _activeQueries.TryRemove(queryId, out _);
            sw.Stop();
        }

        return new ExecuteQueryResult(
            QueryId: queryId,
            ResultSets: resultSets,
            Messages: messages,
            ElapsedMs: sw.ElapsedMilliseconds,
            TotalRowsAffected: totalRowsAffected,
            Cancelled: cancelled,
            OpenTransactionCount: openTranCount);
    }

    /// <summary>
    /// Streams SqlDataReader output directly to a local CSV or JSON file with O(1) memory overhead,
    /// bypassing WebView2 IPC serialization limits for very large datasets (500k+ rows).
    /// </summary>
    public async Task<ExportQueryResult> ExportQueryToFileAsync(ExportQueryParams request, CancellationToken ct = default)
    {
        var sw = Stopwatch.StartNew();
        var queryId = string.IsNullOrWhiteSpace(request.QueryId) ? Guid.NewGuid().ToString("N") : request.QueryId;
        var format = request.Format?.Trim().ToLowerInvariant() == "json" ? "json" : "csv";

        if (string.IsNullOrWhiteSpace(request.OutputPath))
        {
            return new ExportQueryResult(queryId, false, "", format, 0, sw.ElapsedMilliseconds, ErrorMessage: "OutputPath is required.");
        }

        var batches = SplitBatches(request.Sql);
        if (batches.Count == 0)
        {
            return new ExportQueryResult(queryId, false, request.OutputPath, format, 0, sw.ElapsedMilliseconds, ErrorMessage: "Query is empty.");
        }

        if (request.ReadOnly)
        {
            foreach (var batch in batches)
            {
                var check = ReadOnlyGuard.Check(batch.Sql);
                if (!check.IsAllowed)
                {
                    return new ExportQueryResult(
                        queryId,
                        false,
                        request.OutputPath,
                        format,
                        0,
                        sw.ElapsedMilliseconds,
                        BlockedByReadOnlyGuard: true,
                        GuardReason: check.Reason,
                        ErrorMessage: check.Reason);
                }
            }
        }
        else if (!request.ConfirmDangerousWrite)
        {
            foreach (var batch in batches)
            {
                var danger = ReadOnlyGuard.CheckDangerousWrites(batch.Sql);
                if (danger.IsDangerous)
                {
                    return new ExportQueryResult(
                        queryId,
                        false,
                        request.OutputPath,
                        format,
                        0,
                        sw.ElapsedMilliseconds,
                        RequiresDangerousWriteConfirmation: true,
                        DangerousWriteWarning: danger.Reason,
                        ErrorMessage: danger.Reason);
                }
            }
        }

        using var linkedCts = CancellationTokenSource.CreateLinkedTokenSource(ct);
        var queryContext = new ActiveQueryContext(linkedCts);
        _activeQueries[queryId] = queryContext;

        long rowsExported = 0;

        try
        {
            var normalized = NormalizeConnectionString(request.ConnectionString, databaseOverride: request.DatabaseOverride);
            await using var conn = new SqlConnection(normalized);
            await conn.OpenAsync(linkedCts.Token);

            // Execute preceding setup batches if any; stream the first result-returning batch to disk
            foreach (var batch in batches)
            {
                await using var cmd = conn.CreateCommand();
                cmd.CommandText = batch.Sql;
                cmd.CommandTimeout = Math.Max(0, request.CommandTimeoutSeconds);
                queryContext.CurrentCommand = cmd;

                await using var reader = await cmd.ExecuteReaderAsync(CommandBehavior.SequentialAccess, linkedCts.Token);
                do
                {
                    if (reader.FieldCount == 0)
                    {
                        continue;
                    }

                    if (format == "csv")
                    {
                        rowsExported = await StreamReaderToCsvFileAsync(reader, request.OutputPath, linkedCts.Token);
                    }
                    else
                    {
                        rowsExported = await StreamReaderToJsonFileAsync(reader, request.OutputPath, linkedCts.Token);
                    }

                    sw.Stop();
                    return new ExportQueryResult(queryId, true, request.OutputPath, format, rowsExported, sw.ElapsedMilliseconds);
                }
                while (await reader.NextResultAsync(linkedCts.Token));
            }

            sw.Stop();
            return new ExportQueryResult(
                queryId,
                false,
                request.OutputPath,
                format,
                0,
                sw.ElapsedMilliseconds,
                ErrorMessage: "Query did not return any result set to export.");
        }
        catch (OperationCanceledException)
        {
            sw.Stop();
            return new ExportQueryResult(queryId, false, request.OutputPath, format, rowsExported, sw.ElapsedMilliseconds, Cancelled: true, ErrorMessage: "Export cancelled by user.");
        }
        catch (Exception ex)
        {
            sw.Stop();
            return new ExportQueryResult(queryId, false, request.OutputPath, format, rowsExported, sw.ElapsedMilliseconds, ErrorMessage: FormatExceptionMessage(ex));
        }
        finally
        {
            _activeQueries.TryRemove(queryId, out _);
        }
    }

    private static async Task<long> StreamReaderToCsvFileAsync(SqlDataReader reader, string outputPath, CancellationToken ct)
    {
        await using var stream = new FileStream(outputPath, FileMode.Create, FileAccess.Write, FileShare.None, 65_536, useAsync: true);
        await using var writer = new StreamWriter(stream, new UTF8Encoding(encoderShouldEmitUTF8Identifier: true), 65_536);

        var fieldCount = reader.FieldCount;
        var headerSb = new StringBuilder();
        for (var i = 0; i < fieldCount; i++)
        {
            if (i > 0) headerSb.Append(',');
            var colName = reader.GetName(i);
            AppendCsvCell(headerSb, string.IsNullOrEmpty(colName) ? $"column_{i + 1}" : colName);
        }
        await writer.WriteLineAsync(headerSb.ToString());

        long count = 0;
        var rowSb = new StringBuilder(256);
        while (await reader.ReadAsync(ct))
        {
            rowSb.Clear();
            for (var i = 0; i < fieldCount; i++)
            {
                if (i > 0) rowSb.Append(',');
                var converted = ConvertCellValue(reader.GetValue(i));
                if (converted is not null)
                {
                    AppendCsvCell(rowSb, Convert.ToString(converted, CultureInfo.InvariantCulture) ?? string.Empty);
                }
            }
            await writer.WriteLineAsync(rowSb.ToString());
            count++;
        }

        await writer.FlushAsync(ct);
        return count;
    }

    private static void AppendCsvCell(StringBuilder sb, string value)
    {
        if (value.IndexOfAny([',', '"', '\r', '\n']) >= 0)
        {
            sb.Append('"');
            sb.Append(value.Replace("\"", "\"\""));
            sb.Append('"');
        }
        else
        {
            sb.Append(value);
        }
    }

    private static async Task<long> StreamReaderToJsonFileAsync(SqlDataReader reader, string outputPath, CancellationToken ct)
    {
        await using var stream = new FileStream(outputPath, FileMode.Create, FileAccess.Write, FileShare.None, 65_536, useAsync: true);
        await using var jsonWriter = new Utf8JsonWriter(stream, new JsonWriterOptions { Indented = true });

        var fieldCount = reader.FieldCount;
        var colNames = new string[fieldCount];
        var counts = new Dictionary<string, int>(StringComparer.Ordinal);
        for (var i = 0; i < fieldCount; i++)
        {
            var raw = reader.GetName(i);
            var baseName = string.IsNullOrEmpty(raw) ? $"column_{i + 1}" : raw;
            counts.TryGetValue(baseName, out var seen);
            counts[baseName] = seen + 1;
            colNames[i] = seen == 0 ? baseName : $"{baseName}_{seen + 1}";
        }

        jsonWriter.WriteStartArray();
        long count = 0;
        while (await reader.ReadAsync(ct))
        {
            jsonWriter.WriteStartObject();
            for (var i = 0; i < fieldCount; i++)
            {
                jsonWriter.WritePropertyName(colNames[i]);
                var val = ConvertCellValue(reader.GetValue(i));
                switch (val)
                {
                    case null:
                        jsonWriter.WriteNullValue();
                        break;
                    case string s:
                        jsonWriter.WriteStringValue(s);
                        break;
                    case bool b:
                        jsonWriter.WriteBooleanValue(b);
                        break;
                    case int n:
                        jsonWriter.WriteNumberValue(n);
                        break;
                    case long l:
                        jsonWriter.WriteNumberValue(l);
                        break;
                    case short sh:
                        jsonWriter.WriteNumberValue(sh);
                        break;
                    case byte by:
                        jsonWriter.WriteNumberValue(by);
                        break;
                    case double d:
                        jsonWriter.WriteNumberValue(d);
                        break;
                    case float f:
                        jsonWriter.WriteNumberValue(f);
                        break;
                    default:
                        jsonWriter.WriteStringValue(Convert.ToString(val, CultureInfo.InvariantCulture));
                        break;
                }
            }
            jsonWriter.WriteEndObject();
            count++;

            if (count % 500 == 0)
            {
                await jsonWriter.FlushAsync(ct);
            }
        }
        jsonWriter.WriteEndArray();
        await jsonWriter.FlushAsync(ct);
        return count;
    }

    public async Task<EstimatedPlanResult> GetEstimatedPlanAsync(EstimatedPlanParams request, CancellationToken ct = default)
    {
        var sw = Stopwatch.StartNew();
        var planXmls = new List<string>();
        var statements = new List<PlanStatementSummary>();
        var messages = new List<QueryMessage>();

        var batches = SplitBatches(request.Sql);
        if (batches.Count == 0)
        {
            return new EstimatedPlanResult(false, planXmls, statements, messages, sw.ElapsedMilliseconds, "Query is empty.");
        }

        try
        {
            var normalized = NormalizeConnectionString(request.ConnectionString, connectTimeoutOverride: 30, databaseOverride: request.DatabaseOverride);
            await using var conn = new SqlConnection(normalized);
            await conn.OpenAsync(ct);

            await using (var onCmd = conn.CreateCommand())
            {
                onCmd.CommandText = "SET SHOWPLAN_XML ON;";
                await onCmd.ExecuteNonQueryAsync(ct);
            }

            try
            {
                foreach (var batch in batches)
                {
                    await using var cmd = conn.CreateCommand();
                    cmd.CommandText = batch.Sql;
                    cmd.CommandTimeout = 30;

                    await using var reader = await cmd.ExecuteReaderAsync(ct);
                    do
                    {
                        while (await reader.ReadAsync(ct))
                        {
                            if (!reader.IsDBNull(0))
                            {
                                var xml = reader.GetString(0);
                                planXmls.Add(xml);
                                statements.AddRange(ParseShowplanSummaries(xml));
                            }
                        }
                    }
                    while (await reader.NextResultAsync(ct));
                }
            }
            finally
            {
                try
                {
                    await using var offCmd = conn.CreateCommand();
                    offCmd.CommandText = "SET SHOWPLAN_XML OFF;";
                    await offCmd.ExecuteNonQueryAsync(CancellationToken.None);
                }
                catch
                {
                    // Connection closing anyway
                }
            }

            messages.Add(new QueryMessage(
                Severity: "info",
                Text: $"Generated {planXmls.Count} estimated execution plan(s) ({statements.Count} statement(s)) without executing the query.",
                Timestamp: DateTimeOffset.UtcNow));

            sw.Stop();
            return new EstimatedPlanResult(true, planXmls, statements, messages, sw.ElapsedMilliseconds);
        }
        catch (Exception ex)
        {
            sw.Stop();
            var formatted = FormatExceptionMessage(ex);
            messages.Add(new QueryMessage("error", formatted, Timestamp: DateTimeOffset.UtcNow));
            return new EstimatedPlanResult(false, planXmls, statements, messages, sw.ElapsedMilliseconds, formatted);
        }
    }

    public static List<PlanStatementSummary> ParseShowplanSummaries(string showplanXml)
    {
        var results = new List<PlanStatementSummary>();
        if (string.IsNullOrWhiteSpace(showplanXml))
        {
            return results;
        }

        try
        {
            var doc = XDocument.Parse(showplanXml);
            foreach (var elem in doc.Descendants())
            {
                var local = elem.Name.LocalName;
                if (local is not ("StmtSimple" or "StmtCond" or "StmtCursor"))
                {
                    continue;
                }

                var text = elem.Attribute("StatementText")?.Value?.Trim() ?? string.Empty;
                var type = elem.Attribute("StatementType")?.Value;
                double? cost = double.TryParse(
                    elem.Attribute("StatementSubTreeCost")?.Value,
                    NumberStyles.Float,
                    CultureInfo.InvariantCulture,
                    out var parsedCost)
                    ? parsedCost
                    : null;
                double? estRows = double.TryParse(
                    elem.Attribute("StatementEstRows")?.Value,
                    NumberStyles.Float,
                    CultureInfo.InvariantCulture,
                    out var parsedRows)
                    ? parsedRows
                    : null;
                var hasMissingIndex = elem.Descendants().Any(d => d.Name.LocalName == "MissingIndexes");

                results.Add(new PlanStatementSummary(text, type, cost, estRows, hasMissingIndex));
            }
        }
        catch
        {
            // Keep raw XML available even if XML parsing encounters an unexpected schema
        }

        return results;
    }

    public CancelQueryResult CancelQuery(string queryId)
    {
        if (string.IsNullOrWhiteSpace(queryId) || !_activeQueries.TryGetValue(queryId, out var ctx))
        {
            return new CancelQueryResult(queryId, Found: false, Cancelled: false);
        }

        try
        {
            ctx.CurrentCommand?.Cancel();
        }
        catch
        {
            // Best-effort TDS attention packet; cancellation token below also fires
        }

        try
        {
            ctx.Cts.Cancel();
            return new CancelQueryResult(queryId, Found: true, Cancelled: true);
        }
        catch
        {
            return new CancelQueryResult(queryId, Found: true, Cancelled: false);
        }
    }

    public static object? ConvertCellValue(object? raw)
    {
        if (raw is null or DBNull)
        {
            return null;
        }

        return raw switch
        {
            string s => s,
            bool b => b,
            byte or sbyte or short or ushort or int or uint => raw,
            long l => Math.Abs(l) > 9_007_199_254_740_991L ? l.ToString(CultureInfo.InvariantCulture) : l,
            ulong ul => ul > 9_007_199_254_740_991UL ? ul.ToString(CultureInfo.InvariantCulture) : (long)ul,
            float f => float.IsFinite(f) ? f : f.ToString(CultureInfo.InvariantCulture),
            double d => double.IsFinite(d) ? d : d.ToString(CultureInfo.InvariantCulture),
            decimal dec => dec.ToString(CultureInfo.InvariantCulture),
            DateTime dt => dt.Ticks % TimeSpan.TicksPerMillisecond != 0
                ? dt.ToString("yyyy-MM-dd HH:mm:ss.fffffff", CultureInfo.InvariantCulture)
                : dt.ToString("yyyy-MM-dd HH:mm:ss.fff", CultureInfo.InvariantCulture),
            DateTimeOffset dto => dto.Ticks % TimeSpan.TicksPerMillisecond != 0
                ? dto.ToString("yyyy-MM-dd HH:mm:ss.fffffff zzz", CultureInfo.InvariantCulture)
                : dto.ToString("yyyy-MM-dd HH:mm:ss.fff zzz", CultureInfo.InvariantCulture),
            DateOnly dOnly => dOnly.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
            TimeOnly tOnly => tOnly.ToString("HH:mm:ss.fffffff", CultureInfo.InvariantCulture),
            TimeSpan ts => ts.ToString("c", CultureInfo.InvariantCulture),
            Guid g => g.ToString(),
            byte[] bytes => "0x" + Convert.ToHexString(bytes),
            _ => raw.ToString(),
        };
    }

    private static string FormatExceptionMessage(Exception ex)
    {
        if (ex is SqlException sqlEx && sqlEx.Errors.Count > 0)
        {
            return string.Join(Environment.NewLine, sqlEx.Errors.Cast<SqlError>().Select(e =>
                $"Msg {e.Number}, Level {e.Class}, State {e.State}: {e.Message}"));
        }

        return ex.InnerException != null ? $"{ex.Message} ({ex.InnerException.Message})" : ex.Message;
    }
}
