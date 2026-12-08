using AwesomeAssertions;
using Microsoft.EntityFrameworkCore;
using NyriaNest.Api.Tests.TestSupport;
using NyriaNest.Domain.Constants;
using NyriaNest.Domain.Entities;
using NyriaNest.Domain.Enums;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using static NyriaNest.Api.Tests.TestSupport.ApiResponses;

namespace NyriaNest.Api.Tests.Api.Friends;

/// <summary>
/// #84: the api/friends endpoints. The rules themselves are in FriendshipServiceTests; these check
/// the routes, that "me" comes from the token, the status codes, and that the limits come from
/// configuration (appsettings: 100 / 10).
/// </summary>
public class FriendsRoutesTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task Request_Accept_AndTurnOnSharing_ShowUpInBothOverviews()
    {
        var (me, meUser) = await factory.LoginAsAsync();
        var (anna, annaUser) = await factory.LoginAsAsync();

        var sent = await me.PostAsJsonAsync("api/friends/requests", new { userName = annaUser.UserName }, Ct);
        sent.StatusCode.Should().Be(HttpStatusCode.OK, await sent.Content.ReadAsStringAsync(Ct));
        var id = (await ResultOf(sent)).GetProperty("id").GetInt32();

        var received = (await OverviewOf(anna)).GetProperty("received");
        received.GetArrayLength().Should().Be(1);
        received[0].GetProperty("friendUserName").GetString().Should().Be(meUser.UserName);
        // #168: an admin sees the same overview as the user, pending requests included
        (await AdminOverviewOf(annaUser)).GetRawText().Should().Be((await OverviewOf(anna)).GetRawText());

        (await anna.PutAsync($"api/friends/requests/{id}/accept", null, Ct)).StatusCode.Should().Be(HttpStatusCode.OK);
        var on = await me.PutAsJsonAsync($"api/friends/{id}/sharing/physical-library", new { on = true }, Ct);
        on.StatusCode.Should().Be(HttpStatusCode.OK, await on.Content.ReadAsStringAsync(Ct));

        var mine = await OverviewOf(me);
        var friend = mine.GetProperty("friends")[0];
        friend.GetProperty("friendUserName").GetString().Should().Be(annaUser.UserName);
        friend.GetProperty("iSharePhysicalLibrary").GetBoolean().Should().BeTrue();
        friend.GetProperty("iShareEbooks").GetBoolean().Should().BeFalse();
        mine.GetProperty("physicalLibraryUsed").GetInt32().Should().Be(1);
        mine.GetProperty("physicalLibraryLimit").GetInt32().Should().Be(100);
        mine.GetProperty("ebooksLimit").GetInt32().Should().Be(10);
        (await AdminOverviewOf(meUser)).GetRawText().Should().Be(mine.GetRawText());

        var hers = (await OverviewOf(anna)).GetProperty("friends")[0];
        hers.GetProperty("friendSharesPhysicalLibrary").GetBoolean().Should().BeTrue();
        hers.GetProperty("iSharePhysicalLibrary").GetBoolean().Should().BeFalse();
    }

    [Fact]
    public async Task Ebook_sharing_has_its_own_route()
    {
        var (me, _) = await factory.LoginAsAsync();
        var (anna, annaUser) = await factory.LoginAsAsync();
        var id = await BecomeFriendsAsync(me, anna, annaUser);

        var on = await me.PutAsJsonAsync($"api/friends/{id}/sharing/ebooks", new { on = true }, Ct);

        on.StatusCode.Should().Be(HttpStatusCode.OK);
        var result = await ResultOf(on);
        result.GetProperty("iShareEbooks").GetBoolean().Should().BeTrue();
        result.GetProperty("iSharePhysicalLibrary").GetBoolean().Should().BeFalse();
    }

    [Fact]
    public async Task Turning_on_sharing_before_the_request_is_accepted_Returns404()
    {
        var (me, _) = await factory.LoginAsAsync();
        var (_, annaUser) = await factory.LoginAsAsync();
        var sent = await me.PostAsJsonAsync("api/friends/requests", new { userName = annaUser.UserName }, Ct);
        var id = (await ResultOf(sent)).GetProperty("id").GetInt32();

        var on = await me.PutAsJsonAsync($"api/friends/{id}/sharing/ebooks", new { on = true }, Ct);

        on.StatusCode.Should().Be(HttpStatusCode.NotFound);
    }

    [Fact]
    public async Task Request_to_an_unknown_user_Returns404_and_without_a_user_name_Returns400()
    {
        var (me, _) = await factory.LoginAsAsync();

        (await me.PostAsJsonAsync("api/friends/requests", new { userName = "nobody-here" }, Ct))
            .StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await me.PostAsJsonAsync("api/friends/requests", new { }, Ct))
            .StatusCode.Should().Be(HttpStatusCode.BadRequest);
    }

    [Fact]
    public async Task Someone_else_cant_accept_my_request_Returns404()
    {
        var (me, _) = await factory.LoginAsAsync();
        var (_, annaUser) = await factory.LoginAsAsync();
        var (erik, _) = await factory.LoginAsAsync();
        var sent = await me.PostAsJsonAsync("api/friends/requests", new { userName = annaUser.UserName }, Ct);
        var id = (await ResultOf(sent)).GetProperty("id").GetInt32();

        var response = await erik.PutAsync($"api/friends/requests/{id}/accept", null, Ct);

        response.StatusCode.Should().Be(HttpStatusCode.NotFound);
    }

    [Fact]
    public async Task Decline_and_cancel_answer_200_and_leave_no_open_requests()
    {
        var (me, _) = await factory.LoginAsAsync();
        var (anna, annaUser) = await factory.LoginAsAsync();
        var (_, erikUser) = await factory.LoginAsAsync();
        var toAnna = (await ResultOf(await me.PostAsJsonAsync("api/friends/requests", new { userName = annaUser.UserName }, Ct))).GetProperty("id").GetInt32();
        var toErik = (await ResultOf(await me.PostAsJsonAsync("api/friends/requests", new { userName = erikUser.UserName }, Ct))).GetProperty("id").GetInt32();

        (await anna.PutAsync($"api/friends/requests/{toAnna}/decline", null, Ct)).StatusCode.Should().Be(HttpStatusCode.OK);
        (await me.DeleteAsync($"api/friends/requests/{toErik}", Ct)).StatusCode.Should().Be(HttpStatusCode.OK);

        var mine = await OverviewOf(me);
        mine.GetProperty("sent").GetArrayLength().Should().Be(0);
        mine.GetProperty("friends").GetArrayLength().Should().Be(0);
    }

    [Fact]
    public async Task Remove_ends_the_friendship_for_both()
    {
        var (me, _) = await factory.LoginAsAsync();
        var (anna, annaUser) = await factory.LoginAsAsync();
        var id = await BecomeFriendsAsync(me, anna, annaUser);

        var response = await anna.DeleteAsync($"api/friends/{id}", Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        (await OverviewOf(me)).GetProperty("friends").GetArrayLength().Should().Be(0);
        (await OverviewOf(anna)).GetProperty("friends").GetArrayLength().Should().Be(0);
    }

    [Fact]
    public async Task Search_finds_by_the_start_of_the_user_name_and_returns_nothing_personal()
    {
        var (me, _) = await factory.LoginAsAsync();
        var target = await factory.CreateUserAsync();
        var start = target.UserName![..^2];

        var response = await me.GetAsync($"api/friends/search?userName={start}", Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        var body = await response.Content.ReadAsStringAsync(Ct);
        var found = JsonDocument.Parse(body).RootElement.GetProperty("result");
        found.EnumerateArray().Select(u => u.GetProperty("userName").GetString()).Should().Contain(target.UserName);
        body.Should().NotContain(target.Email!).And.NotContain("firstName");
    }

    [Fact]
    public async Task A_deleted_account_cant_be_found_or_sent_a_request()
    {
        // #90: the row stays with a placeholder user name, which must lead nowhere
        var (me, _) = await factory.LoginAsAsync();
        var target = await factory.CreateUserAsync();
        (await factory.DeleteAccountAsync(target, DeletedBy.Admin)).EnsureSuccessStatusCode();
        var placeholder = await factory.WithDbAsync(db =>
            db.Users.Where(u => u.Id == target.Id).Select(u => u.UserName!).SingleAsync(Ct));

        var search = await ResultOf(await me.GetAsync($"api/friends/search?userName={placeholder[..^2]}", Ct));
        var request = await me.PostAsJsonAsync("api/friends/requests", new { userName = placeholder }, Ct);

        search.EnumerateArray().Should().BeEmpty();
        request.StatusCode.Should().Be(HttpStatusCode.NotFound);
    }

    // ---- #144: the user page, GET api/users/{userName} ----

    [Fact]
    public async Task User_page_of_a_non_friend_has_user_name_picture_and_bio_but_no_name_email_or_sharing()
    {
        var (me, _) = await factory.LoginAsAsync();
        var target = await WithProfileAsync(await factory.CreateUserAsync());

        var response = await me.GetAsync($"api/users/{target.UserName}", Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        var body = await response.Content.ReadAsStringAsync(Ct);
        var page = await ResultOf(response);
        page.GetProperty("userName").GetString().Should().Be(target.UserName);
        page.GetProperty("profilePictureUrl").GetString().Should().Be(target.ProfilePictureUrl);
        page.GetProperty("bio").GetString().Should().Be(target.Bio);
        page.GetProperty("isMe").GetBoolean().Should().BeFalse();
        page.GetProperty("status").ValueKind.Should().Be(JsonValueKind.Null);
        page.GetProperty("friend").ValueKind.Should().Be(JsonValueKind.Null);
        body.Should().NotContain(target.Email!).And.NotContain(target.FirstName).And.NotContain(target.LastName);
    }

    [Fact]
    public async Task User_page_shows_a_pending_request_from_both_sides_without_the_name()
    {
        var (me, meUser) = await factory.LoginAsAsync();
        var (anna, annaUser) = await factory.LoginAsAsync();
        await WithProfileAsync(annaUser);
        var id = (await ResultOf(await me.PostAsJsonAsync("api/friends/requests", new { userName = annaUser.UserName }, Ct))).GetProperty("id").GetInt32();

        var response = await me.GetAsync($"api/users/{annaUser.UserName}", Ct);
        var mine = await ResultOf(response);
        var hers = await ResultOf(await anna.GetAsync($"api/users/{meUser.UserName}", Ct));

        mine.GetProperty("friendshipId").GetInt32().Should().Be(id);
        mine.GetProperty("status").GetInt32().Should().Be((int)FriendshipStatus.Pending);
        mine.GetProperty("sentByMe").GetBoolean().Should().BeTrue();
        mine.GetProperty("friend").ValueKind.Should().Be(JsonValueKind.Null);
        hers.GetProperty("friendshipId").GetInt32().Should().Be(id);
        hers.GetProperty("sentByMe").GetBoolean().Should().BeFalse();
        (await response.Content.ReadAsStringAsync(Ct)).Should().NotContain(annaUser.FirstName).And.NotContain(annaUser.Email!);
    }

    [Fact]
    public async Task User_page_of_a_friend_also_has_the_name_friends_since_and_sharing_each_way()
    {
        var (me, _) = await factory.LoginAsAsync();
        var (anna, annaUser) = await factory.LoginAsAsync();
        await WithProfileAsync(annaUser);
        var id = await BecomeFriendsAsync(me, anna, annaUser);
        (await anna.PutAsJsonAsync($"api/friends/{id}/sharing/physical-library", new { on = true }, Ct)).EnsureSuccessStatusCode();
        (await me.PutAsJsonAsync($"api/friends/{id}/sharing/ebooks", new { on = true }, Ct)).EnsureSuccessStatusCode();

        var response = await me.GetAsync($"api/users/{annaUser.UserName}", Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        var page = await ResultOf(response);
        page.GetProperty("friendshipId").GetInt32().Should().Be(id);
        page.GetProperty("status").GetInt32().Should().Be((int)FriendshipStatus.Accepted);
        var friend = page.GetProperty("friend");
        friend.GetProperty("firstName").GetString().Should().Be(annaUser.FirstName);
        friend.GetProperty("lastName").GetString().Should().Be(annaUser.LastName);
        friend.GetProperty("friendsSince").GetDateTime().Should().BeCloseTo(DateTime.UtcNow, TimeSpan.FromMinutes(1));
        friend.GetProperty("friendSharesPhysicalLibrary").GetBoolean().Should().BeTrue();
        friend.GetProperty("friendSharesEbooks").GetBoolean().Should().BeFalse();
        friend.GetProperty("iSharePhysicalLibrary").GetBoolean().Should().BeFalse();
        friend.GetProperty("iShareEbooks").GetBoolean().Should().BeTrue();
        (await response.Content.ReadAsStringAsync(Ct)).Should().NotContain(annaUser.Email!);
    }

    [Fact]
    public async Task My_own_user_page_shows_what_others_see_without_my_name()
    {
        var (me, meUser) = await factory.LoginAsAsync();
        await WithProfileAsync(meUser);

        var response = await me.GetAsync($"api/users/{meUser.UserName}", Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        var page = await ResultOf(response);
        page.GetProperty("isMe").GetBoolean().Should().BeTrue();
        page.GetProperty("bio").GetString().Should().Be(meUser.Bio);
        page.GetProperty("friend").ValueKind.Should().Be(JsonValueKind.Null);
        (await response.Content.ReadAsStringAsync(Ct)).Should().NotContain(meUser.FirstName).And.NotContain(meUser.Email!);
    }

    [Fact]
    public async Task User_page_of_a_deleted_or_unknown_user_Returns404_and_without_logging_in_Returns401()
    {
        var (me, _) = await factory.LoginAsAsync();
        var target = await factory.CreateUserAsync();
        (await factory.DeleteAccountAsync(target, DeletedBy.Admin)).EnsureSuccessStatusCode();
        var placeholder = await factory.WithDbAsync(db =>
            db.Users.Where(u => u.Id == target.Id).Select(u => u.UserName!).SingleAsync(Ct));
        var someone = await factory.CreateUserAsync();

        (await me.GetAsync($"api/users/{placeholder}", Ct)).StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await me.GetAsync("api/users/nobody-here", Ct)).StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await factory.CreateClient().GetAsync($"api/users/{someone.UserName}", Ct)).StatusCode.Should().Be(HttpStatusCode.Unauthorized);
    }

    // ---- Helpers ----

    /// <summary>
    /// #144: gives <paramref name="user"/> a bio, a picture and a first and last name that appear nowhere
    /// else (TestData uses the user name as the last name), so a test can check the name is left out.
    /// </summary>
    private async Task<User> WithProfileAsync(User user)
    {
        var tag = Guid.NewGuid().ToString("N")[..8];
        user.FirstName = $"First{tag}";
        user.LastName = $"Last{tag}";
        user.Bio = $"Reads a lot {tag}";
        user.ProfilePictureUrl = $"/profile-pictures/{tag}.png";
        await factory.WithDbAsync(db => db.Users.Where(u => u.Id == user.Id).ExecuteUpdateAsync(s => s
            .SetProperty(u => u.FirstName, user.FirstName)
            .SetProperty(u => u.LastName, user.LastName)
            .SetProperty(u => u.Bio, user.Bio)
            .SetProperty(u => u.ProfilePictureUrl, user.ProfilePictureUrl), Ct));
        return user;
    }

    private async Task<int> BecomeFriendsAsync(HttpClient from, HttpClient to, User toUser)
    {
        var sent = await from.PostAsJsonAsync("api/friends/requests", new { userName = toUser.UserName }, Ct);
        var id = (await ResultOf(sent)).GetProperty("id").GetInt32();
        (await to.PutAsync($"api/friends/requests/{id}/accept", null, Ct)).EnsureSuccessStatusCode();
        return id;
    }

    private static async Task<JsonElement> OverviewOf(HttpClient client)
    {
        var response = await client.GetAsync("api/friends", Ct);
        response.StatusCode.Should().Be(HttpStatusCode.OK);
        return await ResultOf(response);
    }

    /// <summary>#168: the user's overview as an admin sees it on the user details page.</summary>
    private async Task<JsonElement> AdminOverviewOf(User user)
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var response = await admin.GetAsync($"api/User/{user.Id}/friends", Ct);
        response.StatusCode.Should().Be(HttpStatusCode.OK);
        return await ResultOf(response);
    }
}
