using Microsoft.VisualStudio.TestTools.UnitTesting;

namespace LocalZeroSql.Engine.Tests;

[TestClass]
public sealed class DisconnectAllTests
{
    [TestMethod]
    public async Task DisconnectAll_WithNothingConnected_Succeeds()
    {
        var router = new JsonRpcRouter(new SqlService(), new SchemaService());

        var response = await router.HandleLineAsync("""{"jsonrpc":"2.0","id":1,"method":"session.disconnectAll","params":{}}""");

        Assert.IsNotNull(response);
        Assert.IsNull(response.Error);
        Assert.AreEqual(new DisconnectAllResult(0, 0), response.Result);
    }
}
