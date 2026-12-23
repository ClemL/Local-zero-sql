using Microsoft.Data.SqlClient;
using Microsoft.VisualStudio.TestTools.UnitTesting;

namespace LocalZeroSql.Engine.Tests;

[TestClass]
public sealed class RoundTripTests
{
    [TestMethod]
    [DataRow("SELECT * FROM dbo.Claims", true)]
    [DataRow("-- note\nselect top 5 * from t where a = 'x; delete' order by 1;", true)]
    [DataRow("WITH c AS (SELECT 1 AS a) SELECT * FROM c", true)]
    [DataRow("SELECT a FROM t UNION ALL SELECT a FROM u EXCEPT SELECT a FROM v", true)]
    [DataRow("SELECT CASE WHEN a = 1 THEN 2 END, (SELECT MAX(b) FROM u) FROM t", true)]
    [DataRow("SELECT * FROM t SELECT * FROM u", false)]
    [DataRow("SELECT * FROM t; SELECT * FROM u", false)]
    [DataRow("SELECT * FROM t\nUPDATE t SET a = 1 WHERE b = 2", false)]
    [DataRow("SELECT * FROM t; PRINT 'x'", false)]
    [DataRow("SELECT * FROM t COMMIT", false)]
    [DataRow("WITH c AS (SELECT 1 AS a) DELETE FROM c", false)]
    [DataRow("SELECT * FROM t EXEC dbo.usp_Load", false)]
    [DataRow("EXEC dbo.usp_Report", false)]
    [DataRow("dbo.usp_Report", false)]
    [DataRow("", false)]
    public void SingleSelect_IsOnlyOneSelectAndNothingElse(string sql, bool expected)
    {
        Assert.AreEqual(expected, SingleSelect.Is(sql));
    }

    /// <summary>The probe reads private SqlClient properties; this fails if an upgrade renames them.</summary>
    [TestMethod]
    public void OpenTransactionProbe_IsSupportedByThisSqlClientVersion()
    {
        Assert.IsTrue(OpenTransactionProbe.IsSupported);
    }

    [TestMethod]
    public void OpenTransactionProbe_WithoutAnswer_SaysToAskTheServer()
    {
        using var connection = new SqlConnection();
        Assert.IsTrue(OpenTransactionProbe.MayHaveOpenTransaction(connection));
    }
}
