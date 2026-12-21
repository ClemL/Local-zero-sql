using System.Text.Json;
using Microsoft.VisualStudio.TestTools.UnitTesting;

namespace LocalZeroSql.Engine.Tests;

[TestClass]
public sealed class JsonRpcHandlerTests
{
    private sealed class StubSchemaService : ISchemaService
    {
        public Task<List<DatabaseNode>> GetDatabasesAsync(string connectionString, CancellationToken ct = default) =>
            Task.FromResult(new List<DatabaseNode> { new("SalesDb", "ONLINE") });

        public Task<List<SchemaNode>> GetSchemasAsync(string connectionString, string? databaseOverride = null, CancellationToken ct = default) =>
            Task.FromResult(new List<SchemaNode> { new("dbo", 4, 2, 1, 1) });

        public Task<List<SchemaObjectNode>> GetObjectsAsync(string connectionString, string schemaName, string? databaseOverride = null, CancellationToken ct = default) =>
            Task.FromResult(new List<SchemaObjectNode>
            {
                new(schemaName, "Orders", "TABLE", 1250),
                new(schemaName, "vActiveOrders", "VIEW"),
                new(schemaName, "usp_GetOrders", "PROCEDURE"),
            });

        public Task<List<ColumnNode>> GetColumnsAsync(string connectionString, string schemaName, string objectName, string? databaseOverride = null, CancellationToken ct = default) =>
            Task.FromResult(new List<ColumnNode>
            {
                new("OrderId", "int", 4, 10, 0, false, true, true),
            });

        public Task<List<IndexNode>> GetIndexesAsync(string connectionString, string schemaName, string objectName, string? databaseOverride = null, CancellationToken ct = default) =>
            Task.FromResult(new List<IndexNode>
            {
                new("PK_Orders", "CLUSTERED", true, true, ["OrderId"]),
            });

        public Task<ObjectDefinitionResult> GetObjectDefinitionAsync(string connectionString, string schemaName, string objectName, string? databaseOverride = null, CancellationToken ct = default) =>
            Task.FromResult(new ObjectDefinitionResult(schemaName, objectName, "VIEW", "CREATE VIEW dbo.vActiveOrders AS SELECT 1 AS Id;"));
    }

    private JsonRpcRouter CreateRouter(Action? onShutdown = null) =>
        new(new SqlService(), new StubSchemaService(), onShutdown);

    [TestMethod]
    public async Task Health_ReturnsOkAndRuntimeInfo()
    {
        var router = CreateRouter();
        var response = await router.HandleLineAsync("""{"jsonrpc":"2.0","id":1,"method":"health"}""");

        Assert.IsNotNull(response);
        Assert.IsNull(response.Error);
        Assert.IsInstanceOfType<HealthResult>(response.Result);
        var health = (HealthResult)response.Result;
        Assert.AreEqual("ok", health.Status);
        Assert.IsFalse(string.IsNullOrWhiteSpace(health.Runtime));
    }

    [TestMethod]
    public async Task ConnectionParse_ReturnsParsedConnectionInfo()
    {
        var router = CreateRouter();
        const string req = """
            {"jsonrpc":"2.0","id":"req-2","method":"connection.parse","params":{"connectionString":"Server=sql.local;Database=AppDb;Authentication=Active Directory Interactive;"}}
            """;

        var response = await router.HandleLineAsync(req);

        Assert.IsNotNull(response);
        Assert.IsNull(response.Error);
        var info = (ParsedConnectionInfo)response.Result!;
        Assert.IsTrue(info.IsValid);
        Assert.AreEqual("sql.local", info.DataSource);
        Assert.AreEqual("AppDb", info.InitialCatalog);
        Assert.AreEqual("Entra ID (Interactive / WAM)", info.AuthMode);
    }

    [TestMethod]
    public async Task QueryExecute_BlockedByReadOnlyGuard_NeverConnects()
    {
        var router = CreateRouter();
        const string req = """
            {"jsonrpc":"2.0","id":3,"method":"query.execute","params":{"queryId":"q-1","connectionString":"Server=nonexistent.invalid;Database=Prod;Integrated Security=True;","sql":"DROP TABLE dbo.Customers;","readOnly":true}}
            """;

        var response = await router.HandleLineAsync(req);

        Assert.IsNotNull(response);
        Assert.IsNull(response.Error);
        var result = (ExecuteQueryResult)response.Result!;
        Assert.IsTrue(result.BlockedByReadOnlyGuard);
        Assert.IsNotNull(result.GuardReason);
        Assert.AreEqual(0, result.ResultSets.Count);
    }

    [TestMethod]
    public async Task QueryExecute_MissingWhereWithoutConfirmation_RequiresConfirmation()
    {
        var router = CreateRouter();
        const string req = """
            {"jsonrpc":"2.0","id":31,"method":"query.execute","params":{"queryId":"q-danger","connectionString":"Server=nonexistent.invalid;Database=Prod;Integrated Security=True;","sql":"DELETE FROM dbo.Customers;","readOnly":false,"confirmDangerousWrite":false}}
            """;

        var response = await router.HandleLineAsync(req);

        Assert.IsNotNull(response);
        Assert.IsNull(response.Error);
        var result = (ExecuteQueryResult)response.Result!;
        Assert.IsTrue(result.RequiresDangerousWriteConfirmation);
        Assert.IsNotNull(result.DangerousWriteWarning);
    }

    [TestMethod]
    public async Task QueryCheckSafety_DetectsUnfilteredUpdate()
    {
        var router = CreateRouter();
        const string req = """
            {"jsonrpc":"2.0","id":32,"method":"query.checkSafety","params":{"sql":"UPDATE dbo.Users SET Active = 0;"}}
            """;

        var response = await router.HandleLineAsync(req);

        Assert.IsNotNull(response);
        Assert.IsNull(response.Error);
        var result = (DangerousWriteCheckResult)response.Result!;
        Assert.IsTrue(result.IsDangerous);
        Assert.AreEqual("UPDATE", result.StatementType);
    }

    [TestMethod]
    public async Task QueryCancel_UnknownQuery_ReturnsNotFound()
    {
        var router = CreateRouter();
        var response = await router.HandleLineAsync("""{"jsonrpc":"2.0","id":4,"method":"query.cancel","params":{"queryId":"missing"}}""");

        Assert.IsNotNull(response);
        Assert.IsNull(response.Error);
        var result = (CancelQueryResult)response.Result!;
        Assert.IsFalse(result.Found);
        Assert.IsFalse(result.Cancelled);
    }

    [TestMethod]
    public async Task SessionClose_UnknownSession_ReturnsClosedFalse()
    {
        var router = CreateRouter();
        var response = await router.HandleLineAsync("""{"jsonrpc":"2.0","id":41,"method":"session.close","params":{"sessionId":"tab-missing"}}""");

        Assert.IsNotNull(response);
        Assert.IsNull(response.Error);
        var result = (CloseSessionResult)response.Result!;
        Assert.IsFalse(result.Closed);
    }

    [TestMethod]
    public async Task QueryExportToFile_BlockedByReadOnlyGuard_NeverConnects()
    {
        var router = CreateRouter();
        const string req = """
            {"jsonrpc":"2.0","id":42,"method":"query.exportToFile","params":{"queryId":"exp-1","connectionString":"Server=nonexistent.invalid;Database=Prod;Integrated Security=True;","sql":"DROP TABLE dbo.Orders;","outputPath":"/tmp/out.csv","format":"csv","readOnly":true}}
            """;

        var response = await router.HandleLineAsync(req);

        Assert.IsNotNull(response);
        Assert.IsNull(response.Error);
        var result = (ExportQueryResult)response.Result!;
        Assert.IsFalse(result.Success);
        Assert.IsTrue(result.BlockedByReadOnlyGuard);
    }

    [TestMethod]
    public async Task SchemaObjects_MissingSchemaName_ReturnsInvalidParams()
    {
        var router = CreateRouter();
        var response = await router.HandleLineAsync("""{"jsonrpc":"2.0","id":5,"method":"schema.objects","params":{"connectionString":"Server=localhost;"}}""");

        Assert.IsNotNull(response);
        Assert.IsNotNull(response.Error);
        Assert.AreEqual(-32602, response.Error.Code);
    }

    [TestMethod]
    public async Task SchemaObjects_WithValidSchema_ReturnsObjectsAndRowCounts()
    {
        var router = CreateRouter();
        var response = await router.HandleLineAsync("""{"jsonrpc":"2.0","id":6,"method":"schema.objects","params":{"connectionString":"Server=localhost;","schemaName":"dbo","databaseOverride":"SalesDb"}}""");

        Assert.IsNotNull(response);
        Assert.IsNull(response.Error);
        var objs = (List<SchemaObjectNode>)response.Result!;
        Assert.AreEqual(3, objs.Count);
        Assert.AreEqual("Orders", objs[0].Name);
        Assert.AreEqual(1250L, objs[0].RowCount);
    }

    [TestMethod]
    public async Task SchemaIndexesAndDefinition_ReturnStubData()
    {
        var router = CreateRouter();
        var idxResp = await router.HandleLineAsync("""{"jsonrpc":"2.0","id":61,"method":"schema.indexes","params":{"connectionString":"Server=localhost;","schemaName":"dbo","objectName":"Orders"}}""");
        var defResp = await router.HandleLineAsync("""{"jsonrpc":"2.0","id":62,"method":"schema.definition","params":{"connectionString":"Server=localhost;","schemaName":"dbo","objectName":"vActiveOrders"}}""");

        Assert.IsNull(idxResp?.Error);
        var indexes = (List<IndexNode>)idxResp!.Result!;
        Assert.AreEqual(1, indexes.Count);
        Assert.AreEqual("PK_Orders", indexes[0].Name);

        Assert.IsNull(defResp?.Error);
        var def = (ObjectDefinitionResult)defResp!.Result!;
        Assert.AreEqual("VIEW", def.ObjectType);
        Assert.IsTrue(def.Definition.Contains("CREATE VIEW"));
    }

    [TestMethod]
    public async Task UnknownMethod_ReturnsMethodNotFoundError()
    {
        var router = CreateRouter();
        var response = await router.HandleLineAsync("""{"jsonrpc":"2.0","id":7,"method":"does.not.exist"}""");

        Assert.IsNotNull(response);
        Assert.IsNotNull(response.Error);
        Assert.AreEqual(-32601, response.Error.Code);
    }

    [TestMethod]
    public async Task MalformedJson_ReturnsParseError()
    {
        var router = CreateRouter();
        var response = await router.HandleLineAsync("{not valid json");

        Assert.IsNotNull(response);
        Assert.IsNotNull(response.Error);
        Assert.AreEqual(-32700, response.Error.Code);
    }

    [TestMethod]
    public async Task Shutdown_TriggersCallback()
    {
        var triggered = false;
        var router = CreateRouter(() => triggered = true);

        var response = await router.HandleLineAsync("""{"jsonrpc":"2.0","id":8,"method":"shutdown"}""");

        Assert.IsNotNull(response);
        Assert.IsNull(response.Error);
        Assert.IsTrue(triggered);

        var serialized = JsonSerializer.Serialize(response, JsonDefaults.Options);
        Assert.IsTrue(serialized.Contains("\"shuttingDown\":true", StringComparison.Ordinal));
    }
}
