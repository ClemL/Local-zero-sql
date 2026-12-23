using System.Text;
using Microsoft.Data.SqlClient;

namespace LocalZeroSql.Engine;

public interface ISchemaService
{
    Task<List<DatabaseNode>> GetDatabasesAsync(string connectionString, CancellationToken ct = default);
    Task<List<SchemaNode>> GetSchemasAsync(string connectionString, string? databaseOverride = null, CancellationToken ct = default);
    Task<List<SchemaObjectNode>> GetObjectsAsync(string connectionString, string schemaName, string? databaseOverride = null, CancellationToken ct = default);
    Task<List<ColumnNode>> GetColumnsAsync(string connectionString, string schemaName, string objectName, string? databaseOverride = null, CancellationToken ct = default);
    Task<List<IndexNode>> GetIndexesAsync(string connectionString, string schemaName, string objectName, string? databaseOverride = null, CancellationToken ct = default);
    Task<ObjectDefinitionResult> GetObjectDefinitionAsync(string connectionString, string schemaName, string objectName, string? databaseOverride = null, CancellationToken ct = default);
}

public sealed class SchemaService : ISchemaService
{
    // For commands only. A different connect timeout would give metadata its own connection pool, and the first
    // query would then have to sign in again.
    private const int MetadataTimeoutSeconds = 15;

    public async Task<List<DatabaseNode>> GetDatabasesAsync(string connectionString, CancellationToken ct = default)
    {
        var results = new List<DatabaseNode>();
        var normalized = SqlService.NormalizeConnectionString(connectionString);

        await using var conn = new SqlConnection(normalized);
        await conn.OpenAsync(ct);

        const string sql = @"
SELECT name, state_desc
FROM sys.databases
WHERE state = 0
ORDER BY CASE WHEN name = DB_NAME() THEN 0 ELSE 1 END, name;";

        try
        {
            await using var cmd = conn.CreateCommand();
            cmd.CommandText = sql;
            cmd.CommandTimeout = MetadataTimeoutSeconds;

            await using var reader = await cmd.ExecuteReaderAsync(ct);
            while (await reader.ReadAsync(ct))
            {
                results.Add(new DatabaseNode(
                    Name: reader.GetString(0),
                    StateDesc: reader.IsDBNull(1) ? "ONLINE" : reader.GetString(1)));
            }
        }
        catch (SqlException)
        {
            if (!string.IsNullOrWhiteSpace(conn.Database))
            {
                results.Add(new DatabaseNode(conn.Database, "ONLINE"));
            }
        }

        return results;
    }

    public async Task<List<SchemaNode>> GetSchemasAsync(
        string connectionString,
        string? databaseOverride = null,
        CancellationToken ct = default)
    {
        var results = new List<SchemaNode>();
        var normalized = SqlService.NormalizeConnectionString(connectionString, databaseOverride: databaseOverride);

        await using var conn = new SqlConnection(normalized);
        await conn.OpenAsync(ct);

        const string sql = @"
SELECT
    s.name,
    COUNT(DISTINCT CASE WHEN o.type = 'U' THEN o.object_id END) AS table_count,
    COUNT(DISTINCT CASE WHEN o.type = 'V' THEN o.object_id END) AS view_count,
    COUNT(DISTINCT CASE WHEN o.type = 'P' THEN o.object_id END) AS proc_count,
    COUNT(DISTINCT CASE WHEN o.type IN ('FN', 'IF', 'TF') THEN o.object_id END) AS func_count
FROM sys.schemas s
LEFT JOIN sys.objects o ON o.schema_id = s.schema_id AND o.is_ms_shipped = 0 AND o.type IN ('U', 'V', 'P', 'FN', 'IF', 'TF')
WHERE s.schema_id < 16384
  AND s.name NOT IN ('guest', 'INFORMATION_SCHEMA', 'sys')
GROUP BY s.name
HAVING COUNT(o.object_id) > 0 OR s.name = 'dbo'
ORDER BY CASE WHEN s.name = 'dbo' THEN 0 ELSE 1 END, s.name;";

        await using var cmd = conn.CreateCommand();
        cmd.CommandText = sql;
        cmd.CommandTimeout = MetadataTimeoutSeconds;

        await using var reader = await cmd.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct))
        {
            results.Add(new SchemaNode(
                Name: reader.GetString(0),
                TableCount: reader.GetInt32(1),
                ViewCount: reader.GetInt32(2),
                ProcedureCount: reader.GetInt32(3),
                FunctionCount: reader.GetInt32(4)));
        }

        return results;
    }

    public async Task<List<SchemaObjectNode>> GetObjectsAsync(
        string connectionString,
        string schemaName,
        string? databaseOverride = null,
        CancellationToken ct = default)
    {
        var results = new List<SchemaObjectNode>();
        var normalized = SqlService.NormalizeConnectionString(connectionString, databaseOverride: databaseOverride);

        await using var conn = new SqlConnection(normalized);
        await conn.OpenAsync(ct);

        // Fast metadata row count via sys.dm_db_partition_stats (no table scans!)
        const string sql = @"
SELECT
    s.name AS schema_name,
    o.name AS object_name,
    CASE o.type
        WHEN 'U' THEN 'TABLE'
        WHEN 'V' THEN 'VIEW'
        WHEN 'P' THEN 'PROCEDURE'
        ELSE 'FUNCTION'
    END AS object_type,
    CASE WHEN o.type = 'U' THEN ISNULL(ps.row_count, 0) ELSE NULL END AS approx_rows
FROM sys.objects o
INNER JOIN sys.schemas s ON s.schema_id = o.schema_id
LEFT JOIN (
    SELECT object_id, SUM(row_count) AS row_count
    FROM sys.dm_db_partition_stats
    WHERE index_id IN (0, 1)
    GROUP BY object_id
) ps ON ps.object_id = o.object_id
WHERE s.name = @schemaName
  AND o.is_ms_shipped = 0
  AND o.type IN ('U', 'V', 'P', 'FN', 'IF', 'TF')
ORDER BY
    CASE o.type WHEN 'U' THEN 0 WHEN 'V' THEN 1 WHEN 'P' THEN 2 ELSE 3 END,
    o.name;";

        await using var cmd = conn.CreateCommand();
        cmd.CommandText = sql;
        cmd.CommandTimeout = MetadataTimeoutSeconds;
        cmd.Parameters.AddWithValue("@schemaName", schemaName);

        await using var reader = await cmd.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct))
        {
            results.Add(new SchemaObjectNode(
                Schema: reader.GetString(0),
                Name: reader.GetString(1),
                ObjectType: reader.GetString(2),
                RowCount: reader.IsDBNull(3) ? null : reader.GetInt64(3)));
        }

        return results;
    }

    public async Task<List<ColumnNode>> GetColumnsAsync(
        string connectionString,
        string schemaName,
        string objectName,
        string? databaseOverride = null,
        CancellationToken ct = default)
    {
        var results = new List<ColumnNode>();
        var normalized = SqlService.NormalizeConnectionString(connectionString, databaseOverride: databaseOverride);

        await using var conn = new SqlConnection(normalized);
        await conn.OpenAsync(ct);

        const string sql = @"
SELECT
    c.name AS column_name,
    ty.name AS data_type,
    CAST(c.max_length AS INT) AS max_length,
    CAST(c.precision AS INT) AS precision_val,
    CAST(c.scale AS INT) AS scale_val,
    c.is_nullable,
    CAST(CASE WHEN pk.column_id IS NOT NULL THEN 1 ELSE 0 END AS BIT) AS is_primary_key,
    c.is_identity
FROM sys.columns c
INNER JOIN sys.objects o ON o.object_id = c.object_id
INNER JOIN sys.schemas s ON s.schema_id = o.schema_id
INNER JOIN sys.types ty ON ty.user_type_id = c.user_type_id
LEFT JOIN (
    SELECT ic.object_id, ic.column_id
    FROM sys.indexes i
    INNER JOIN sys.index_columns ic ON ic.object_id = i.object_id AND ic.index_id = i.index_id
    WHERE i.is_primary_key = 1
) pk ON pk.object_id = c.object_id AND pk.column_id = c.column_id
WHERE s.name = @schemaName
  AND o.name = @objectName
  AND o.type IN ('U', 'V')
ORDER BY c.column_id;";

        await using var cmd = conn.CreateCommand();
        cmd.CommandText = sql;
        cmd.CommandTimeout = MetadataTimeoutSeconds;
        cmd.Parameters.AddWithValue("@schemaName", schemaName);
        cmd.Parameters.AddWithValue("@objectName", objectName);

        await using var reader = await cmd.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct))
        {
            var dataType = reader.GetString(1);
            var rawMaxLength = reader.GetInt32(2);
            int? displayLength = dataType.Equals("nvarchar", StringComparison.OrdinalIgnoreCase) ||
                                 dataType.Equals("nchar", StringComparison.OrdinalIgnoreCase)
                ? (rawMaxLength == -1 ? -1 : rawMaxLength / 2)
                : rawMaxLength;

            results.Add(new ColumnNode(
                Name: reader.GetString(0),
                DataType: dataType,
                MaxLength: displayLength,
                Precision: reader.GetInt32(3),
                Scale: reader.GetInt32(4),
                IsNullable: reader.GetBoolean(5),
                IsPrimaryKey: reader.GetBoolean(6),
                IsIdentity: reader.GetBoolean(7)));
        }

        return results;
    }

    public async Task<List<IndexNode>> GetIndexesAsync(
        string connectionString,
        string schemaName,
        string objectName,
        string? databaseOverride = null,
        CancellationToken ct = default)
    {
        var results = new List<IndexNode>();
        var normalized = SqlService.NormalizeConnectionString(connectionString, databaseOverride: databaseOverride);

        await using var conn = new SqlConnection(normalized);
        await conn.OpenAsync(ct);

        const string sql = @"
SELECT
    i.name AS index_name,
    i.type_desc AS index_type,
    i.is_primary_key,
    i.is_unique,
    c.name AS column_name,
    ic.is_included_column,
    ic.key_ordinal
FROM sys.indexes i
INNER JOIN sys.objects o ON o.object_id = i.object_id
INNER JOIN sys.schemas s ON s.schema_id = o.schema_id
INNER JOIN sys.index_columns ic ON ic.object_id = i.object_id AND ic.index_id = i.index_id
INNER JOIN sys.columns c ON c.object_id = ic.object_id AND c.column_id = ic.column_id
WHERE s.name = @schemaName
  AND o.name = @objectName
  AND i.name IS NOT NULL
ORDER BY i.is_primary_key DESC, i.name, ic.is_included_column, ic.key_ordinal;";

        await using var cmd = conn.CreateCommand();
        cmd.CommandText = sql;
        cmd.CommandTimeout = MetadataTimeoutSeconds;
        cmd.Parameters.AddWithValue("@schemaName", schemaName);
        cmd.Parameters.AddWithValue("@objectName", objectName);

        var grouped = new Dictionary<string, (string Type, bool IsPk, bool IsUnique, List<string> Cols)>(StringComparer.Ordinal);
        var order = new List<string>();

        await using var reader = await cmd.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct))
        {
            var idxName = reader.GetString(0);
            if (!grouped.TryGetValue(idxName, out var entry))
            {
                entry = (reader.GetString(1), reader.GetBoolean(2), reader.GetBoolean(3), new List<string>());
                grouped[idxName] = entry;
                order.Add(idxName);
            }

            var colName = reader.GetString(4);
            var isIncluded = reader.GetBoolean(5);
            entry.Cols.Add(isIncluded ? $"{colName} (INC)" : colName);
        }

        foreach (var name in order)
        {
            var entry = grouped[name];
            results.Add(new IndexNode(name, entry.Type, entry.IsPk, entry.IsUnique, entry.Cols));
        }

        return results;
    }

    public async Task<ObjectDefinitionResult> GetObjectDefinitionAsync(
        string connectionString,
        string schemaName,
        string objectName,
        string? databaseOverride = null,
        CancellationToken ct = default)
    {
        var normalized = SqlService.NormalizeConnectionString(connectionString, databaseOverride: databaseOverride);

        await using var conn = new SqlConnection(normalized);
        await conn.OpenAsync(ct);

        const string metaSql = @"
SELECT
    CASE o.type
        WHEN 'U' THEN 'TABLE'
        WHEN 'V' THEN 'VIEW'
        WHEN 'P' THEN 'PROCEDURE'
        ELSE 'FUNCTION'
    END AS object_type,
    OBJECT_DEFINITION(o.object_id) AS definition_text
FROM sys.objects o
INNER JOIN sys.schemas s ON s.schema_id = o.schema_id
WHERE s.name = @schemaName
  AND o.name = @objectName
  AND o.type IN ('U', 'V', 'P', 'FN', 'IF', 'TF');";

        string objectType = "TABLE";
        string? definition = null;

        await using (var cmd = conn.CreateCommand())
        {
            cmd.CommandText = metaSql;
            cmd.CommandTimeout = MetadataTimeoutSeconds;
            cmd.Parameters.AddWithValue("@schemaName", schemaName);
            cmd.Parameters.AddWithValue("@objectName", objectName);

            await using var reader = await cmd.ExecuteReaderAsync(ct);
            if (!await reader.ReadAsync(ct))
            {
                throw new InvalidOperationException($"Object [{schemaName}].[{objectName}] was not found.");
            }

            objectType = reader.GetString(0);
            definition = reader.IsDBNull(1) ? null : reader.GetString(1);
        }

        if (objectType != "TABLE")
        {
            return new ObjectDefinitionResult(
                schemaName,
                objectName,
                objectType,
                definition ?? $"-- Definition for [{schemaName}].[{objectName}] is encrypted or unavailable.");
        }

        // Synthesize clean CREATE TABLE DDL from catalog columns & indexes
        var columns = await GetColumnsAsync(connectionString, schemaName, objectName, databaseOverride, ct);
        var indexes = await GetIndexesAsync(connectionString, schemaName, objectName, databaseOverride, ct);
        var ddl = GenerateCreateTableDdl(schemaName, objectName, columns, indexes);

        return new ObjectDefinitionResult(schemaName, objectName, "TABLE", ddl);
    }

    public static string GenerateCreateTableDdl(
        string schemaName,
        string tableName,
        IReadOnlyList<ColumnNode> columns,
        IReadOnlyList<IndexNode> indexes)
    {
        var sb = new StringBuilder();
        sb.AppendLine($"CREATE TABLE [{schemaName}].[{tableName}]");
        sb.AppendLine("(");

        var pk = indexes.FirstOrDefault(i => i.IsPrimaryKey);
        var lines = new List<string>();

        foreach (var col in columns)
        {
            var typeSpec = FormatColumnType(col);
            var identity = col.IsIdentity ? " IDENTITY(1,1)" : "";
            var nullability = col.IsNullable ? " NULL" : " NOT NULL";
            lines.Add($"    [{col.Name}] {typeSpec}{identity}{nullability}");
        }

        if (pk is not null && pk.Columns.Count > 0)
        {
            var pkCols = string.Join(", ", pk.Columns.Select(c => $"[{c.Replace(" (INC)", "")}]"));
            var cluster = pk.IndexType.Contains("CLUSTERED", StringComparison.OrdinalIgnoreCase) &&
                          !pk.IndexType.Contains("NONCLUSTERED", StringComparison.OrdinalIgnoreCase)
                ? "CLUSTERED"
                : "NONCLUSTERED";
            lines.Add($"    CONSTRAINT [{pk.Name}] PRIMARY KEY {cluster} ({pkCols})");
        }

        sb.AppendLine(string.Join(",\n", lines));
        sb.AppendLine(");");

        foreach (var idx in indexes.Where(i => !i.IsPrimaryKey))
        {
            var unique = idx.IsUnique ? "UNIQUE " : "";
            var keyCols = idx.Columns.Where(c => !c.EndsWith(" (INC)", StringComparison.Ordinal)).Select(c => $"[{c}]").ToList();
            var incCols = idx.Columns.Where(c => c.EndsWith(" (INC)", StringComparison.Ordinal))
                .Select(c => $"[{c[..^6]}]").ToList();

            sb.AppendLine();
            sb.Append($"CREATE {unique}{idx.IndexType} INDEX [{idx.Name}] ON [{schemaName}].[{tableName}] ({string.Join(", ", keyCols)})");
            if (incCols.Count > 0)
            {
                sb.Append($" INCLUDE ({string.Join(", ", incCols)})");
            }
            sb.AppendLine(";");
        }

        return sb.ToString();
    }

    private static string FormatColumnType(ColumnNode col)
    {
        var dt = col.DataType.ToLowerInvariant();
        if (dt is "varchar" or "nvarchar" or "char" or "nchar" or "varbinary" or "binary")
        {
            var len = col.MaxLength == -1 ? "MAX" : (col.MaxLength?.ToString() ?? "MAX");
            return $"{dt.ToUpperInvariant()}({len})";
        }
        if (dt is "decimal" or "numeric")
        {
            return $"{dt.ToUpperInvariant()}({col.Precision ?? 18}, {col.Scale ?? 0})";
        }
        return dt.ToUpperInvariant();
    }
}
