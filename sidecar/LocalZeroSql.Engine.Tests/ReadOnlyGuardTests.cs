using Microsoft.VisualStudio.TestTools.UnitTesting;

namespace LocalZeroSql.Engine.Tests;

[TestClass]
public sealed class ReadOnlyGuardTests
{
    [TestMethod]
    [DataRow("SELECT * FROM dbo.Orders WHERE CreatedAt > '2026-01-01';")]
    [DataRow("WITH Recent AS (SELECT TOP 10 Id, Name FROM dbo.Users) SELECT * FROM Recent;")]
    [DataRow("SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED; SELECT COUNT(*) FROM dbo.Logs;")]
    [DataRow("SELECT 'DROP TABLE dbo.Users; DELETE FROM dbo.Orders;' AS DemoText;")]
    [DataRow("-- UPDATE dbo.Users SET Active = 0\n/* TRUNCATE TABLE dbo.Audit */\nSELECT 1;")]
    [DataRow("/* outer /* nested DELETE FROM dbo.X */ still comment DROP TABLE y */ SELECT 1;")]
    [DataRow("SELECT [Delete], [Update], \"Drop\", t.Alter FROM dbo.[Insert] AS t;")]
    public void Check_SafeReadOnlyQueries_AreAllowed(string sql)
    {
        var result = ReadOnlyGuard.Check(sql);

        Assert.IsTrue(result.IsAllowed, $"Expected allowed for: {sql}, got: {result.Reason}");
        Assert.IsNull(result.BlockedKeyword);
    }

    [TestMethod]
    [DataRow("UPDATE dbo.Users SET Name = 'X' WHERE Id = 1;", "UPDATE")]
    [DataRow("DELETE FROM dbo.Users WHERE Id = 1;", "DELETE")]
    [DataRow("DROP TABLE dbo.Users;", "DROP")]
    [DataRow("TRUNCATE TABLE dbo.Logs;", "TRUNCATE")]
    [DataRow("ALTER TABLE dbo.Users ADD Phone NVARCHAR(20);", "ALTER")]
    [DataRow("INSERT INTO dbo.Users (Name) VALUES ('Alice');", "INSERT")]
    [DataRow("MERGE dbo.Target USING dbo.Source ON Target.Id = Source.Id WHEN MATCHED THEN UPDATE SET Target.Val = Source.Val;", "MERGE")]
    [DataRow("CREATE TABLE dbo.NewTable (Id INT PRIMARY KEY);", "CREATE")]
    [DataRow("WITH cte AS (SELECT Id FROM dbo.Users) DELETE FROM cte;", "DELETE")]
    [DataRow("EXEC dbo.sp_DoSomething;", "EXEC")]
    [DataRow("SELECT * INTO dbo.BackupUsers FROM dbo.Users;", "SELECT INTO")]
    public void Check_MutatingQueries_AreBlocked(string sql, string expectedKeyword)
    {
        var result = ReadOnlyGuard.Check(sql);

        Assert.IsFalse(result.IsAllowed, $"Expected blocked for: {sql}");
        Assert.AreEqual(expectedKeyword, result.BlockedKeyword);
        Assert.IsNotNull(result.Reason);
    }

    [TestMethod]
    [DataRow("DELETE FROM dbo.Users;", "DELETE")]
    [DataRow("UPDATE dbo.Users SET Active = 0;", "UPDATE")]
    [DataRow("UPDATE dbo.Users SET Score = (SELECT MAX(Score) FROM dbo.Scores WHERE Active = 1);", "UPDATE")]
    [DataRow("WITH cte AS (SELECT Id FROM dbo.Users WHERE Active = 0) DELETE FROM cte;", "DELETE")]
    [DataRow("SELECT 1; DELETE FROM dbo.AuditLogs", "DELETE")]
    public void CheckDangerousWrites_MissingTopLevelWhere_IsFlagged(string sql, string expectedStmt)
    {
        var result = ReadOnlyGuard.CheckDangerousWrites(sql);

        Assert.IsTrue(result.IsDangerous, $"Expected dangerous write warning for: {sql}");
        Assert.AreEqual(expectedStmt, result.StatementType);
        Assert.IsNotNull(result.Reason);
    }

    [TestMethod]
    [DataRow("DELETE FROM dbo.Users WHERE Id = 42;")]
    [DataRow("UPDATE dbo.Users SET Active = 0 WHERE LastLogin < '2025-01-01';")]
    [DataRow("MERGE dbo.Target USING dbo.Source ON Target.Id = Source.Id WHEN MATCHED THEN UPDATE SET Target.Val = Source.Val WHEN NOT MATCHED BY SOURCE THEN DELETE;")]
    [DataRow("CREATE TABLE dbo.Child (Id INT, ParentId INT REFERENCES dbo.Parent(Id) ON DELETE CASCADE);")]
    [DataRow("UPDATE STATISTICS dbo.Orders;")]
    [DataRow("SELECT 'DELETE FROM dbo.Users;' AS Note;")]
    [DataRow("-- UPDATE dbo.Users SET Active = 0\nSELECT 1;")]
    public void CheckDangerousWrites_SafeOrScopedStatements_AreNotFlagged(string sql)
    {
        var result = ReadOnlyGuard.CheckDangerousWrites(sql);

        Assert.IsFalse(result.IsDangerous, $"Did not expect warning for: {sql} (got: {result.Reason})");
    }
}
