using AwesomeAssertions;
using NyriaNest.Api.Tests.TestSupport;
using System.Net;
using System.Net.Http.Json;

namespace NyriaNest.Api.Tests.Controllers;

/// <summary>
/// Who may call what: every route here needs a login (401 without one), and the admin routes
/// also need an admin (403 for a user). Security finding 1 (#48) and the routes added since.
/// A new route that needs a login, or an admin, gets a row here.
/// The login check runs before the API reads the request, so the rows use book 1004 (or an id
/// that doesn't exist) and an empty body. Tests that also check nothing changed stay with
/// their feature, e.g. CreateAdmin_AsAdmin_Returns403_AndCreatesNoAccount.
/// </summary>
public class AuthGuardTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    public static TheoryData<string, string> UserRoutes => new()
    {
        // My account
        { "GET", "api/UserActions/me" },
        { "PUT", "api/UserActions/update" },
        { "POST", "api/UserActions/avatar" },
        { "GET", "api/friends" },
        { "GET", "api/notifications" },
        { "GET", "api/notifications/unread-count" },
        // Reading list and reviews
        { "GET", "api/UserActions/favorites" },
        { "PUT", "api/UserActions/favorite/1001" },
        { "DELETE", "api/UserActions/unfavorite/1001" },
        { "GET", "api/UserActions/reviews" },
        { "POST", "api/UserActions/newReview" },
        { "PUT", "api/UserActions/editReview/1001" },
        { "DELETE", "api/UserActions/deleteReview/1001" },
        { "PUT", "api/UserActions/editRating/1001" },
        { "DELETE", "api/UserActions/deleteRating/1001" },
        { "GET", "api/Book/1004/epub" },
        // Borrowing from friends
        { "POST", "api/borrow-requests" },
        { "GET", "api/borrow-requests/incoming" },
        { "GET", "api/borrow-requests/mine" },
        { "GET", "api/UserActions/checkedout" },
        { "GET", "api/UserActions/loan-history" },
        { "PUT", "api/UserActions/report-returned/1001" },
        { "PUT", "api/UserActions/request-extension/1004" },
        { "GET", "api/UserActions/reserved" },
        { "PUT", "api/UserActions/reserve/1001" },
        { "PUT", "api/UserActions/unreserve/1001" },
        // My books
        { "POST", "api/my/books" },
        { "GET", "api/my/books/1004/history" },
        { "POST", "api/my/books/1004/lend" },
        { "POST", "api/my/books/1004/return" },
        { "PUT", "api/my/books/1004/due-date" },
        { "PUT", "api/my/books/1004/cover" },
    };

    public static TheoryData<string, string> AdminRoutes => new()
    {
        { "GET", "api/User" },
        { "GET", "api/Book/catalogue" },
        { "GET", "api/Book/history/1004" },
        { "GET", "api/Book/1004/reservations" },
        { "POST", "api/Book/1004/lend" },
        { "POST", "api/Book/1004/return" },
        { "PUT", "api/Book/1004/due-date" },
        { "PUT", "api/Book/1004/extension/approve" },
    };

    [Theory]
    [MemberData(nameof(UserRoutes))]
    [MemberData(nameof(AdminRoutes))]
    public async Task WithoutLogin_Returns401(string method, string url)
    {
        using var client = factory.CreateClient();

        var response = await SendAsync(client, method, url);

        response.StatusCode.Should().Be(HttpStatusCode.Unauthorized);
    }

    [Theory]
    [MemberData(nameof(AdminRoutes))]
    public async Task AsAUser_Returns403(string method, string url)
    {
        var (client, _) = await factory.LoginAsAsync();

        var response = await SendAsync(client, method, url);

        response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
    }

    private static Task<HttpResponseMessage> SendAsync(HttpClient client, string method, string url)
    {
        // The picture uploads only take a form: with a JSON body no route matches, which is a 404
        HttpContent body = url.EndsWith("/avatar") || url.EndsWith("/cover")
            ? new MultipartFormDataContent()
            : JsonContent.Create(new { });
        var request = new HttpRequestMessage(new HttpMethod(method), url) { Content = body };
        return client.SendAsync(request, Ct);
    }
}
