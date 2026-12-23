using System.Reflection;
using Microsoft.Data.SqlClient;

namespace LocalZeroSql.Engine;

/// <summary>
/// Tells whether a connection has an open transaction without asking the server, which would cost a round trip
/// after every query on a pinned tab. The server reports each begin, commit and rollback to SqlClient, but
/// SqlClient has no public property for it.
/// </summary>
public static class OpenTransactionProbe
{
    private const BindingFlags Any = BindingFlags.Instance | BindingFlags.Public | BindingFlags.NonPublic;

    private static readonly PropertyInfo? InnerConnection =
        typeof(SqlConnection).GetProperty("InnerConnection", Any);

    /// <summary>False only when there is certainly no open transaction; true means ask the server.</summary>
    public static bool MayHaveOpenTransaction(SqlConnection connection)
    {
        try
        {
            var inner = InnerConnection?.GetValue(connection);
            return inner?.GetType().GetProperty("HasLocalTransaction", Any)?.GetValue(inner) is not false;
        }
        catch (Exception ex) when (ex is TargetInvocationException or AmbiguousMatchException)
        {
            return true;
        }
    }

    /// <summary>Whether this SqlClient version still has the properties; a test fails when an upgrade drops them.</summary>
    public static bool IsSupported =>
        InnerConnection is not null &&
        typeof(SqlConnection).Assembly.GetType("Microsoft.Data.SqlClient.Connection.SqlConnectionInternal")
            ?.GetProperty("HasLocalTransaction", Any)?.PropertyType == typeof(bool);
}
