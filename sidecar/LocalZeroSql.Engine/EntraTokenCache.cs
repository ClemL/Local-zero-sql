using System.Collections;
using System.Reflection;
using Microsoft.Data.SqlClient;
using Microsoft.Identity.Client;

namespace LocalZeroSql.Engine;

/// <summary>
/// Makes the next Entra ID connection request a new token, so changed group memberships and roles apply.
/// </summary>
public static class EntraTokenCache
{
    /// <summary>
    /// Signs out the accounts SqlClient used in this process and clears its token caches. Returns the number of
    /// accounts signed out, and a warning when some could not be.
    /// </summary>
    public static async Task<(int SignedOut, string? Warning)> ClearAsync()
    {
        var signedOut = 0;
        string? warning = null;

        // ClearUserTokenCache only forgets the MSAL clients. The Windows broker (WAM) keeps its own copy of the
        // token and can return it to the next client, so remove the accounts through MSAL first.
        var clients = GetPublicClients();
        if (clients is null)
        {
            warning = "This SqlClient version does not expose its sign-in clients, so Windows may reuse the old token until it expires.";
        }

        foreach (var client in clients ?? [])
        {
            try
            {
                foreach (var account in await client.GetAccountsAsync())
                {
                    await client.RemoveAsync(account);
                    signedOut++;
                }
            }
            catch (Exception ex)
            {
                warning = $"An account could not be signed out, so Windows may reuse the old token until it expires: {ex.Message}";
            }
        }

        ActiveDirectoryAuthenticationProvider.ClearUserTokenCache();
        return (signedOut, warning);
    }

    /// <summary>The MSAL clients SqlClient holds, or null when its internals changed. There is no public accessor.</summary>
    public static IReadOnlyList<IPublicClientApplication>? GetPublicClients()
    {
        var field = typeof(ActiveDirectoryAuthenticationProvider)
            .GetField("s_pcaMap", BindingFlags.Static | BindingFlags.NonPublic);
        return field?.GetValue(null) is IDictionary map
            ? map.Values.OfType<IPublicClientApplication>().ToList()
            : null;
    }
}
