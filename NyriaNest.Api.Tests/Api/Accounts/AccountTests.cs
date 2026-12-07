using AwesomeAssertions;
using Microsoft.EntityFrameworkCore;
using NyriaNest.Api.Tests.TestSupport;
using NyriaNest.Domain.Constants;
using System.Net;
using System.Net.Http.Json;
using static NyriaNest.Api.Tests.TestSupport.ApiResponses;

namespace NyriaNest.Api.Tests.Api.Accounts;

/// <summary>
/// Security finding 1 (#48): registering always gives the User role, and "me" returns only my
/// own profile. Registering with an email or username another account already has is turned
/// down with 400 and a message. That every api/UserActions endpoint needs a login is in
/// AuthGuardTests.
/// </summary>
public class AccountTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task Register_WithoutToken_AndWithoutRole_Works()
    {
        // Exactly what the registration page sends: no role
        using var client = factory.CreateClient();
        var name = $"new-{Guid.NewGuid():N}"[..12];
        var before = DateTime.UtcNow;

        var response = await client.PostAsJsonAsync("api/UserActions", new
        {
            userName = name,
            firstName = "New",
            lastName = "Reader",
            email = $"{name}@test.local",
            password = TestAuth.Password,
        }, Ct);

        response.StatusCode.Should().Be(HttpStatusCode.Created);
        (await RoleColumnOf(name)).Should().Be(Roles.User);
        // #127: when the account was made, for Manage users' newest/oldest sort
        var createdAt = await factory.WithDbAsync(db =>
            db.Users.Where(u => u.UserName == name).Select(u => u.CreatedAt).SingleAsync(Ct));
        createdAt.Should().BeOnOrAfter(before).And.BeOnOrBefore(DateTime.UtcNow);
    }

    [Fact]
    public async Task Register_AskingForSuperAdmin_StillGetsUser()
    {
        using var client = factory.CreateClient();
        var name = $"new-{Guid.NewGuid():N}"[..12];

        var response = await client.PostAsJsonAsync("api/UserActions", new
        {
            userName = name,
            firstName = "Sneaky",
            lastName = "Reader",
            email = $"{name}@test.local",
            password = TestAuth.Password,
            role = Roles.SuperAdmin, // ignored
        }, Ct);

        response.StatusCode.Should().Be(HttpStatusCode.Created);
        (await RoleColumnOf(name)).Should().Be(Roles.User);
        var loginToken = await factory.GetTokenAsync(name);
        loginToken.Should().NotBeNullOrEmpty();
        using var asNewUser = factory.CreateClient();
        asNewUser.DefaultRequestHeaders.Authorization = new("Bearer", loginToken);
        (await asNewUser.GetAsync("api/User", Ct)).StatusCode.Should().Be(HttpStatusCode.Forbidden);
    }

    [Fact]
    public async Task Register_WithATakenEmail_Returns400_AndCreatesNoAccount()
    {
        var existing = await factory.CreateUserAsync();
        using var client = factory.CreateClient();

        var response = await Register(client, NewName(), existing.Email!);

        await ShouldBeTurnedDown(response, "Email already exists.");
        (await factory.AccountsWithEmail(existing.Email!)).Should().Be(1);
    }

    [Fact]
    public async Task Register_WithATakenUserName_Returns400_AndCreatesNoAccount()
    {
        var existing = await factory.CreateUserAsync();
        using var client = factory.CreateClient();
        var email = $"{NewName()}@test.local";

        var response = await Register(client, existing.UserName!, email);

        await ShouldBeTurnedDown(response, "UserName already exists.");
        (await factory.AccountsWithEmail(email)).Should().Be(0);
    }

    private Task<string> RoleColumnOf(string userName) => factory.WithDbAsync(db =>
        db.Users.Where(u => u.UserName == userName).Select(u => u.Role).SingleAsync(Ct));

    [Theory]
    [InlineData(Roles.User)]
    [InlineData(Roles.Admin)]
    public async Task Me_ReturnsMyOwnProfile_ForAnyRole(string role)
    {
        // Bug 8: the frontend loaded the profile with the admin-only GET api/User/{id},
        // so regular users got 403 and their name, avatar and notifications never loaded
        var (client, me) = await factory.LoginAsAsync(role);

        var response = await client.GetAsync("api/UserActions/me", Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        var body = await response.Content.ReadAsStringAsync(Ct);
        body.Should().Contain(me.Id).And.Contain(me.UserName!);
        // The profile is a DTO, never the raw Identity user (finding 3)
        body.Should().NotContainEquivalentOf("passwordHash").And.NotContainEquivalentOf("securityStamp");
    }

    [Fact]
    public async Task Me_IncludesMyReadingList()
    {
        // #63 hides the reading list from admins; my own profile still has it
        var (client, me) = await factory.LoginAsAsync();
        var bookId = await factory.AddBookAsync();
        await factory.AddFavoriteAsync(bookId, me.Id);

        var response = await client.GetAsync("api/UserActions/me", Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        var readList = (await ResultOf(response)).GetProperty("readList");
        readList.EnumerateArray().Select(r => r.GetProperty("bookId").GetInt32()).Should().Equal(bookId);
    }

    // ---- Helpers ----

    private static string NewName() => $"new-{Guid.NewGuid():N}"[..12];

    private static Task<HttpResponseMessage> Register(HttpClient client, string userName, string email) =>
        client.PostAsJsonAsync("api/UserActions", new
        {
            userName,
            firstName = "New",
            lastName = "Reader",
            email,
            password = TestAuth.Password,
        }, Ct);
}
