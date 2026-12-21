using Microsoft.VisualStudio.TestTools.UnitTesting;

namespace LocalZeroSql.Engine.Tests;

[TestClass]
public sealed class GoBatchSplitterTests
{
    private readonly SqlService _service = new();

    [TestMethod]
    public void SplitBatches_SplitsOnStandaloneGoCaseInsensitive()
    {
        const string sql = """
            SELECT 1;
            go
            SELECT 2;
              GO  -- trailing comment
            SELECT 3;
            """;

        var batches = _service.SplitBatches(sql);

        Assert.AreEqual(3, batches.Count);
        Assert.AreEqual("SELECT 1;", batches[0].Sql.Trim());
        Assert.AreEqual(1, batches[0].StartLine);
        Assert.AreEqual("SELECT 2;", batches[1].Sql.Trim());
        Assert.AreEqual(3, batches[1].StartLine);
        Assert.AreEqual("SELECT 3;", batches[2].Sql.Trim());
        Assert.AreEqual(5, batches[2].StartLine);
    }

    [TestMethod]
    public void SplitBatches_SupportsRepeatCount()
    {
        const string sql = """
            PRINT 'hello';
            GO 5
            SELECT 1;
            """;

        var batches = _service.SplitBatches(sql);

        Assert.AreEqual(2, batches.Count);
        Assert.AreEqual(5, batches[0].RepeatCount);
        Assert.AreEqual(1, batches[1].RepeatCount);
    }

    [TestMethod]
    public void SplitBatches_DoesNotSplitInsideMultilineStringLiteral()
    {
        const string sql = """
            SELECT 'line 1
            GO
            line 3' AS TextCol;
            GO
            SELECT 2;
            """;

        var batches = _service.SplitBatches(sql);

        Assert.AreEqual(2, batches.Count);
        Assert.IsTrue(batches[0].Sql.Contains("\nGO\n", StringComparison.Ordinal));
        Assert.AreEqual("SELECT 2;", batches[1].Sql.Trim());
    }

    [TestMethod]
    public void SplitBatches_DoesNotSplitInsideNestedBlockComment()
    {
        const string sql = """
            /* outer
               /* inner
            GO
               */
            GO
            */
            SELECT 42;
            """;

        var batches = _service.SplitBatches(sql);

        Assert.AreEqual(1, batches.Count);
        Assert.IsTrue(batches[0].Sql.Contains("SELECT 42;", StringComparison.Ordinal));
    }

    [TestMethod]
    public void SplitBatches_DoesNotSplitWhenGoIsPartOfIdentifierOrStatement()
    {
        const string sql = "SELECT dbo.GetOrder() AS GoColumn FROM dbo.Orders WHERE Status = 'GO';";

        var batches = _service.SplitBatches(sql);

        Assert.AreEqual(1, batches.Count);
        Assert.AreEqual(sql, batches[0].Sql);
    }

    [TestMethod]
    public void SplitBatches_EmptyOrWhitespaceOnly_ReturnsEmpty()
    {
        Assert.AreEqual(0, _service.SplitBatches("   \r\n\t  ").Count);
        Assert.AreEqual(0, _service.SplitBatches("GO\nGO").Count);
    }
}
