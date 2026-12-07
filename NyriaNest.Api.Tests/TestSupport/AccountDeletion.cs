using NyriaNest.Domain.Constants;
using NyriaNest.Domain.Entities;
using System.Net.Http.Headers;
using System.Net.Http.Json;

namespace NyriaNest.Api.Tests.TestSupport;

/// <summary>Who deletes an account in a test (#90): the user themselves, or an admin.</summary>
public enum DeletedBy { Themselves, Admin }

/// <summary>
/// Deletes an account the way the app does, so one test covers both ways in (#90):
/// <code>var response = await factory.DeleteAccountAsync(user, by);</code>
/// </summary>
public static class AccountDeletion
{
    /// <summary>What a deleted account is shown as, wherever its name used to be.</summary>
    public const string DeletedUserName = "Deleted user";

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    /// <summary>
    /// The user deletes their own account with <paramref name="password"/> (DELETE api/UserActions/me),
    /// or a new admin deletes it (DELETE api/User/{id}). Both anonymise it the same way.
    /// </summary>
    public static async Task<HttpResponseMessage> DeleteAccountAsync(this ApiFactory factory, User user, DeletedBy by,
        string password = TestAuth.Password)
    {
        if (by == DeletedBy.Admin)
        {
            var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
            return await admin.DeleteAsync($"api/User/{user.Id}", Ct);
        }

        var client = factory.CreateClient();
        client.DefaultRequestHeaders.Authorization =
            new AuthenticationHeaderValue("Bearer", await factory.GetTokenAsync(user.UserName!));
        return await client.SendAsync(
            new HttpRequestMessage(HttpMethod.Delete, "api/UserActions/me") { Content = JsonContent.Create(new { password }) }, Ct);
    }
}
