using Microsoft.VisualStudio.TestTools.UnitTesting;

namespace LocalZeroSql.Engine.Tests;

[TestClass]
public sealed class ConnectionStringTests
{
    private readonly SqlService _service = new();

    [TestMethod]
    public void Parse_EntraInteractiveConnection_ExtractsMetadataAndAuthMode()
    {
        const string cs =
            "Server=tcp:contoso.database.windows.net,1433;Initial Catalog=SalesProd;Authentication=Active Directory Interactive;Encrypt=True;TrustServerCertificate=False;";

        var parsed = _service.ParseConnectionString(cs);

        Assert.IsTrue(parsed.IsValid);
        Assert.AreEqual("tcp:contoso.database.windows.net,1433", parsed.DataSource);
        Assert.AreEqual("SalesProd", parsed.InitialCatalog);
        Assert.AreEqual("Entra ID (Interactive / WAM)", parsed.AuthMode);
        Assert.IsTrue(parsed.Encrypt);
        Assert.IsFalse(parsed.TrustServerCertificate);
        Assert.IsNull(parsed.ErrorMessage);
    }

    [TestMethod]
    public void Parse_EntraDefaultConnection_ExtractsDefaultAuthMode()
    {
        const string cs =
            "Server=myserver.database.windows.net;Database=Analytics;Authentication=Active Directory Default;Encrypt=Mandatory;";

        var parsed = _service.ParseConnectionString(cs);

        Assert.IsTrue(parsed.IsValid);
        Assert.AreEqual("Analytics", parsed.InitialCatalog);
        Assert.AreEqual("Entra ID (Default)", parsed.AuthMode);
        Assert.IsTrue(parsed.Encrypt);
    }

    [TestMethod]
    public void Parse_EntraServicePrincipalConnection_ExtractsServicePrincipalAuthMode()
    {
        const string cs =
            "Server=myserver.database.windows.net;Database=AppDb;Authentication=Active Directory Service Principal;User Id=client-id;Password=client-secret;";

        var parsed = _service.ParseConnectionString(cs);

        Assert.IsTrue(parsed.IsValid);
        Assert.AreEqual("Entra ID (Service Principal)", parsed.AuthMode);
    }

    [TestMethod]
    public void Parse_WindowsIntegratedSecurity_ExtractsIntegratedAuthMode()
    {
        const string cs = "Server=localhost\\SQLEXPRESS;Database=DevDb;Integrated Security=True;TrustServerCertificate=True;";

        var parsed = _service.ParseConnectionString(cs);

        Assert.IsTrue(parsed.IsValid);
        Assert.AreEqual("localhost\\SQLEXPRESS", parsed.DataSource);
        Assert.AreEqual("DevDb", parsed.InitialCatalog);
        Assert.AreEqual("Windows Integrated", parsed.AuthMode);
        Assert.IsTrue(parsed.TrustServerCertificate);
    }

    [TestMethod]
    public void Parse_SqlServerAuth_ExtractsSqlAuthMode()
    {
        const string cs = "Server=127.0.0.1,1433;Database=master;User ID=sa;Password=StrongPass123!;Encrypt=Optional;";

        var parsed = _service.ParseConnectionString(cs);

        Assert.IsTrue(parsed.IsValid);
        Assert.AreEqual("SQL Server Authentication", parsed.AuthMode);
        Assert.IsFalse(parsed.Encrypt);
    }

    [TestMethod]
    public void Parse_MissingServer_ReturnsInvalid()
    {
        var parsed = _service.ParseConnectionString("Database=TestDb;Integrated Security=True;");

        Assert.IsFalse(parsed.IsValid);
        Assert.IsNotNull(parsed.ErrorMessage);
    }

    [TestMethod]
    public void Parse_MalformedConnectionString_ReturnsInvalidWithMessage()
    {
        var parsed = _service.ParseConnectionString("Server=localhost;InvalidKeyword=123;");

        Assert.IsFalse(parsed.IsValid);
        Assert.IsNotNull(parsed.ErrorMessage);
    }

    [TestMethod]
    public void Normalize_SetsDefaultApplicationName()
    {
        var normalized = SqlService.NormalizeConnectionString("Server=localhost;Database=TestDb;Integrated Security=True;", 10);

        Assert.IsTrue(normalized.Contains("Application Name=LocalZeroSQL", StringComparison.OrdinalIgnoreCase));
        Assert.IsTrue(normalized.Contains("Connect Timeout=10", StringComparison.OrdinalIgnoreCase));
    }

    [TestMethod]
    public void Normalize_AppliesDatabaseOverride()
    {
        var normalized = SqlService.NormalizeConnectionString(
            "Server=localhost;Initial Catalog=MasterDb;Integrated Security=True;",
            databaseOverride: "AnalyticsDb");

        Assert.IsTrue(normalized.Contains("Initial Catalog=AnalyticsDb", StringComparison.OrdinalIgnoreCase));
    }

    [TestMethod]
    public void ParseShowplanSummaries_ExtractsCostRowsAndMissingIndex()
    {
        const string xml = """
            <ShowPlanXML xmlns="http://schemas.microsoft.com/sqlserver/2004/07/showplan">
              <BatchSequence>
                <Batch>
                  <Statements>
                    <StmtSimple StatementText="SELECT * FROM dbo.Orders WHERE CustomerId = 5" StatementType="SELECT" StatementSubTreeCost="0.0425" StatementEstRows="120.5">
                      <QueryPlan>
                        <MissingIndexes>
                          <MissingIndexGroup Impact="88.4" />
                        </MissingIndexes>
                      </QueryPlan>
                    </StmtSimple>
                  </Statements>
                </Batch>
              </BatchSequence>
            </ShowPlanXML>
            """;

        var summaries = SqlService.ParseShowplanSummaries(xml);

        Assert.AreEqual(1, summaries.Count);
        Assert.AreEqual("SELECT", summaries[0].StatementType);
        Assert.AreEqual(0.0425, summaries[0].EstimatedSubtreeCost);
        Assert.AreEqual(120.5, summaries[0].EstimatedRows);
        Assert.IsTrue(summaries[0].HasMissingIndex);
    }

    [TestMethod]
    public void GenerateCreateTableDdl_IncludesColumnsPrimaryKeyAndIndexes()
    {
        var cols = new List<ColumnNode>
        {
            new("OrderId", "int", 4, 10, 0, false, true, true),
            new("CustomerEmail", "nvarchar", 255, 0, 0, false, false, false),
            new("TotalAmount", "decimal", 9, 18, 2, true, false, false),
        };
        var indexes = new List<IndexNode>
        {
            new("PK_Orders", "CLUSTERED", true, true, ["OrderId"]),
            new("IX_Orders_Email", "NONCLUSTERED", false, false, ["CustomerEmail", "TotalAmount (INC)"]),
        };

        var ddl = SchemaService.GenerateCreateTableDdl("dbo", "Orders", cols, indexes);

        Assert.IsTrue(ddl.Contains("CREATE TABLE [dbo].[Orders]"));
        Assert.IsTrue(ddl.Contains("[OrderId] INT IDENTITY(1,1) NOT NULL"));
        Assert.IsTrue(ddl.Contains("[CustomerEmail] NVARCHAR(255) NOT NULL"));
        Assert.IsTrue(ddl.Contains("[TotalAmount] DECIMAL(18, 2) NULL"));
        Assert.IsTrue(ddl.Contains("CONSTRAINT [PK_Orders] PRIMARY KEY CLUSTERED ([OrderId])"));
        Assert.IsTrue(ddl.Contains("CREATE NONCLUSTERED INDEX [IX_Orders_Email] ON [dbo].[Orders] ([CustomerEmail]) INCLUDE ([TotalAmount]);"));
    }

    [TestMethod]
    public void ConvertCellValue_PreservesDatetime2SubMillisecondTicks()
    {
        var baseDt = new DateTime(2026, 12, 20, 14, 30, 45, 123, DateTimeKind.Utc);
        var highPrecisionDt = baseDt.AddTicks(4567); // 123.4567 ms => .1234567

        Assert.AreEqual("2026-12-20 14:30:45.123", SqlService.ConvertCellValue(baseDt));
        Assert.AreEqual("2026-12-20 14:30:45.1234567", SqlService.ConvertCellValue(highPrecisionDt));

        var dto = new DateTimeOffset(highPrecisionDt, TimeSpan.Zero);
        Assert.AreEqual("2026-12-20 14:30:45.1234567 +00:00", SqlService.ConvertCellValue(dto));
    }
}
