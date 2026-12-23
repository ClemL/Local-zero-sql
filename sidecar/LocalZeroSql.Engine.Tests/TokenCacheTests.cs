using Microsoft.VisualStudio.TestTools.UnitTesting;

namespace LocalZeroSql.Engine.Tests;

[TestClass]
public sealed class TokenCacheTests
{
    [TestMethod]
    public async Task ClearTokenCache_WithNothingCached_SucceedsWithoutWarning()
    {
        var router = new JsonRpcRouter(new SqlService(), new SchemaService());

        var response = await router.HandleLineAsync("""{"jsonrpc":"2.0","id":1,"method":"auth.clearTokenCache","params":{}}""");

        Assert.IsNotNull(response);
        Assert.IsNull(response.Error);
        var result = (ClearTokenCacheResult)response.Result!;
        Assert.AreEqual(0, result.SignedOutAccounts);
        Assert.AreEqual(0, result.ClosedSessionIds.Count);
        Assert.IsNull(result.Warning);
    }

    /// <summary>The clients come from a private SqlClient field; this fails if an upgrade renames it.</summary>
    [TestMethod]
    public void PublicClients_AreReachableInThisSqlClientVersion()
    {
        Assert.IsNotNull(EntraTokenCache.GetPublicClients());
    }

    [TestMethod]
    [DataRow("Server=s;Authentication=Active Directory Interactive;", true)]
    [DataRow("Server=s;Authentication=Active Directory Default;", true)]
    [DataRow("Server=s;Authentication=Sql Password;User ID=u;Password=p;", false)]
    [DataRow("Server=s;User ID=u;Password=p;", false)]
    [DataRow("Server=s;Integrated Security=True;", false)]
    public void UsesEntraAuthentication_OnlyForEntraModes(string connectionString, bool expected)
    {
        Assert.AreEqual(expected, SqlService.UsesEntraAuthentication(connectionString));
    }
}
