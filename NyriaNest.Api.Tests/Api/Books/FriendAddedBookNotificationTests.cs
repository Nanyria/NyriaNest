using AwesomeAssertions;
using Microsoft.EntityFrameworkCore;
using NyriaNest.Api.Tests.TestSupport;
using NyriaNest.Domain.Constants;
using NyriaNest.Domain.Enums;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using static NyriaNest.Api.Tests.TestSupport.ApiResponses;

namespace NyriaNest.Api.Tests.Api.Books;

/// <summary>
/// #189: when a friend adds a book of their own, the friends who can see it are told, if they
/// turned it on in Settings (it's off by default). "Can see it" is the sharing settings: paperbacks
/// and hardcovers need "physical books", e-books "e-books" (owners can't add audiobooks). A book an
/// admin adds to the shared library and an edit tell nobody. The other settings (FriendReviewed,
/// SharingEnded) are on by default; the reviews' own tests are in ReviewNotificationTests.
/// </summary>
public class FriendAddedBookNotificationTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private const int FriendAddedBook = (int)NotificationType.FriendAddedBook;
    private const string SettingsUrl = "api/notifications/settings";
    private const string MyBooksUrl = "api/my/books";
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    // ---- Settings ----

    [Fact]
    public async Task Settings_ListTheTypesThatCanBeTurnedOff_WithTheirDefaults()
    {
        var (client, _) = await factory.LoginAsAsync();

        var settings = await SettingsOf(client);

        settings.Should().Equal(
            ((int)NotificationType.FriendReviewed, true),
            ((int)NotificationType.FriendAddedBook, false),
            ((int)NotificationType.SharingEnded, true));
    }

    [Fact]
    public async Task Settings_TurningFriendAddedBookOn_AndOffAgain_IsSaved()
    {
        var (client, _) = await factory.LoginAsAsync();

        await SetAsync(client, FriendAddedBook, enabled: true);
        (await SettingsOf(client)).Should().Contain((FriendAddedBook, true));

        await SetAsync(client, FriendAddedBook, enabled: false);
        (await SettingsOf(client)).Should().Contain((FriendAddedBook, false));
    }

    // ---- who is told ----

    [Fact]
    public async Task FriendAddsABook_ByDefault_DoesNotTellMe()
    {
        var (myClient, me) = await factory.LoginAsAsync();
        var (friendClient, friend) = await factory.LoginAsAsync();
        await factory.BefriendAsync(friend, me); // the friend shares their physical books with me

        await AddMyBookAsync(friendClient, "Off By Default", BookTypeEnums.Paperback);

        (await FriendAddedBookOf(myClient)).Should().BeEmpty();
    }

    [Theory]
    [InlineData(BookTypeEnums.Paperback)]
    [InlineData(BookTypeEnums.Hardcover)]
    public async Task FriendAddsAPhysicalBook_TheyShareWithMe_TellsMe_NamingThemAndTheBook(BookTypeEnums type)
    {
        var (myClient, me) = await factory.LoginAsAsync();
        var (friendClient, friend) = await factory.LoginAsAsync();
        await factory.BefriendAsync(friend, me);
        await SetAsync(myClient, FriendAddedBook, enabled: true);
        var title = $"Book {Guid.NewGuid():N}";

        var bookId = await AddMyBookAsync(friendClient, title, type);

        var item = (await FriendAddedBookOf(myClient)).Should().ContainSingle().Subject;
        item.GetProperty("message").GetString().Should().Be($"{friend.UserName} added {title}.");
        item.GetProperty("bookId").GetInt32().Should().Be(bookId);
        item.GetProperty("bookTitle").GetString().Should().Be(title);
        item.GetProperty("relatedUserName").GetString().Should().Be(friend.UserName);
        item.GetProperty("reviewId").ValueKind.Should().Be(JsonValueKind.Null);
        (await factory.NotificationsOf(friend.Id)).Should().BeEmpty(); // not the one who added it
    }

    [Fact]
    public async Task FriendAddsAnEbook_TheyShareEbooksWithMe_TellsMe()
    {
        var (myClient, me) = await factory.LoginAsAsync();
        var (friendClient, friend) = await factory.LoginAsAsync();
        await factory.BefriendAsync(friend, me, requesterShares: false, requesterSharesEbooks: true);
        await SetAsync(myClient, FriendAddedBook, enabled: true);

        var bookId = await AddMyBookAsync(friendClient, "Shared E-book", BookTypeEnums.EBook);

        (await FriendAddedBookOf(myClient)).Should().ContainSingle()
            .Which.GetProperty("bookId").GetInt32().Should().Be(bookId);
    }

    [Fact]
    public async Task FriendAddsABook_TellsEachFriendWhoCanSeeIt_AndTurnedItOn()
    {
        var (friendClient, friend) = await factory.LoginAsAsync();
        var (firstClient, first) = await factory.LoginAsAsync();
        var (secondClient, second) = await factory.LoginAsAsync();
        var (notOnClient, notOn) = await factory.LoginAsAsync();
        await factory.BefriendAsync(friend, first);
        await factory.BefriendAsync(friend, second);
        await factory.BefriendAsync(friend, notOn);
        await SetAsync(firstClient, FriendAddedBook, enabled: true);
        await SetAsync(secondClient, FriendAddedBook, enabled: true);

        await AddMyBookAsync(friendClient, "For Everyone", BookTypeEnums.Paperback);

        (await FriendAddedBookOf(firstClient)).Should().ContainSingle();
        (await FriendAddedBookOf(secondClient)).Should().ContainSingle();
        (await FriendAddedBookOf(notOnClient)).Should().BeEmpty();
    }

    // ---- who isn't told ----

    [Fact]
    public async Task FriendAddsAPhysicalBook_TheyDoNotShareWithMe_DoesNotTellMe()
    {
        var (myClient, me) = await factory.LoginAsAsync();
        var (friendClient, friend) = await factory.LoginAsAsync();
        // Only e-books are shared, so their paperback is out of my sight
        await factory.BefriendAsync(friend, me, requesterShares: false, requesterSharesEbooks: true);
        await SetAsync(myClient, FriendAddedBook, enabled: true);

        await AddMyBookAsync(friendClient, "Not Shared", BookTypeEnums.Paperback);

        (await FriendAddedBookOf(myClient)).Should().BeEmpty();
    }

    [Fact]
    public async Task FriendAddsAnEbook_TheyOnlySharePhysicalBooks_DoesNotTellMe()
    {
        var (myClient, me) = await factory.LoginAsAsync();
        var (friendClient, friend) = await factory.LoginAsAsync();
        await factory.BefriendAsync(friend, me);
        await SetAsync(myClient, FriendAddedBook, enabled: true);

        await AddMyBookAsync(friendClient, "Unshared E-book", BookTypeEnums.EBook);

        (await FriendAddedBookOf(myClient)).Should().BeEmpty();
    }

    [Fact]
    public async Task SomeoneWhoseFriendRequestIsPending_AddsABook_DoesNotTellMe()
    {
        var (myClient, me) = await factory.LoginAsAsync();
        var (requesterClient, requester) = await factory.LoginAsAsync();
        await factory.BefriendAsync(requester, me, status: FriendshipStatus.Pending);
        await SetAsync(myClient, FriendAddedBook, enabled: true);

        await AddMyBookAsync(requesterClient, "Pending", BookTypeEnums.Paperback);

        (await FriendAddedBookOf(myClient)).Should().BeEmpty();
    }

    [Fact]
    public async Task FriendEditsTheirBook_DoesNotTellMeAgain()
    {
        var (myClient, me) = await factory.LoginAsAsync();
        var (friendClient, friend) = await factory.LoginAsAsync();
        await factory.BefriendAsync(friend, me);
        await SetAsync(myClient, FriendAddedBook, enabled: true);
        var bookId = await AddMyBookAsync(friendClient, "Before", BookTypeEnums.Paperback);

        var edit = await friendClient.PutAsJsonAsync($"{MyBooksUrl}/{bookId}", Body("After", BookTypeEnums.Paperback), Ct);

        edit.StatusCode.Should().Be(HttpStatusCode.OK, await edit.Content.ReadAsStringAsync(Ct));
        (await FriendAddedBookOf(myClient)).Should().ContainSingle();
    }

    [Fact]
    public async Task AnAdminAddsASharedLibraryBook_DoesNotTellTheirFriends()
    {
        var (myClient, me) = await factory.LoginAsAsync();
        var (admin, adminUser) = await factory.LoginAsAsync(Roles.Admin);
        await factory.BefriendAsync(adminUser, me, requesterShares: true, requesterSharesEbooks: true);
        await SetAsync(myClient, FriendAddedBook, enabled: true);

        var response = await admin.PostAsJsonAsync("api/Book", Body("For The Library", BookTypeEnums.EBook), Ct);

        response.IsSuccessStatusCode.Should().BeTrue(await response.Content.ReadAsStringAsync(Ct));
        (await FriendAddedBookOf(myClient)).Should().BeEmpty();
    }

    // ---- Helpers ----

    private async Task<int> AddMyBookAsync(HttpClient client, string title, BookTypeEnums type)
    {
        var response = await client.PostAsJsonAsync(MyBooksUrl, Body(title, type), Ct);
        response.IsSuccessStatusCode.Should().BeTrue(await response.Content.ReadAsStringAsync(Ct));
        return await factory.WithDbAsync(db =>
            db.Books.Where(b => b.Title == title).OrderByDescending(b => b.BookId).Select(b => b.BookId).FirstAsync(Ct));
    }

    /// <summary>What the add/edit form sends, as in MyBooksTests.</summary>
    private static object Body(string title, BookTypeEnums bookType) => new
    {
        title,
        author = "Test Author",
        bookDescription = "A description",
        publicationYear = 2020,
        coverImagePath = (string?)null,
        genres = new[] { GenreEnums.Fiction },
        bookType,
        language = LanguageEnums.English,
    };

    // The caller's FriendAddedBook notifications, as the API returns them
    private static async Task<List<JsonElement>> FriendAddedBookOf(HttpClient client)
    {
        var response = await client.GetAsync("api/notifications?pageSize=50", Ct);
        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        return (await ResultOf(response)).GetProperty("items").EnumerateArray()
            .Where(n => n.GetProperty("type").GetInt32() == FriendAddedBook).ToList();
    }

    private static async Task<List<(int Type, bool Enabled)>> SettingsOf(HttpClient client)
    {
        var response = await client.GetAsync(SettingsUrl, Ct);
        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        return (await ResultOf(response)).EnumerateArray()
            .Select(s => (s.GetProperty("type").GetInt32(), s.GetProperty("enabled").GetBoolean())).ToList();
    }

    private static async Task SetAsync(HttpClient client, int type, bool enabled)
    {
        var response = await client.PutAsJsonAsync($"{SettingsUrl}/{type}", new { enabled }, Ct);
        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
    }
}
