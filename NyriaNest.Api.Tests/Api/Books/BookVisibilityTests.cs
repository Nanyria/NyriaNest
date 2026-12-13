using AwesomeAssertions;
using Microsoft.EntityFrameworkCore;
using NyriaNest.Api.Tests.TestSupport;
using NyriaNest.Domain.Entities;
using NyriaNest.Domain.Enums;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;

namespace NyriaNest.Api.Tests.Api.Books;

/// <summary>
/// #83 step 6a: which books a reader can see: the shared library, their own books, and the
/// physical books of friends who share them with them (#85), not ones an admin marked Lost or
/// Removed. The Library list, favorites, my reading state (#137) and a book's reviews all follow that one rule; any other
/// book looks missing (404). The details of what friends share are in FriendsBooksVisibilityTests.
/// </summary>
public class BookVisibilityTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private const string LibraryUrl = "api/Library";
    private const string NewReviewUrl = "api/UserActions/newReview";
    private static string FavoriteUrl(int bookId) => $"api/UserActions/favorite/{bookId}";
    private static string BookReviewsUrl(int bookId) => $"api/Library/review/{bookId}";
    private static string ReadingStateUrl(int bookId) => $"api/Book/{bookId}/reading-state";
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    public enum Whose { Shared, Mine, SomeoneElses, FriendSharing, FriendNotSharing }

    // ---- The Library list ----

    [Fact]
    public async Task Library_ForAVisitor_HasSharedBooks_ButNobodysOwnBooks()
    {
        var owner = await factory.CreateUserAsync();
        var shared = await factory.AddBookAsync(title: "Visitor sees: shared");
        var owned = await factory.AddBookAsync(owner.Id, title: "Visitor sees: owned");
        using var visitor = factory.CreateClient();

        var books = await LibraryAsync(visitor);

        books.Should().ContainKey(shared).WhoseValue.Should().BeFalse("a visitor owns nothing");
        books.Should().NotContainKey(owned);
    }

    [Fact]
    public async Task Library_ForAUser_HasSharedBooksTheirOwnAndAFriends_MarkedMine_ButNotOtherUsersBooks()
    {
        // A friend's books join the list; they don't replace the shared ones or mine
        var (client, me) = await factory.LoginAsAsync();
        var someoneElse = await factory.CreateUserAsync();
        var friend = await factory.CreateUserAsync();
        await factory.BefriendAsync(friend, me);
        var shared = await factory.AddBookAsync(title: "User sees: shared");
        var mine = await factory.AddBookAsync(me.Id, title: "User sees: mine");
        var friends = await factory.AddBookAsync(friend.Id, title: "User sees: a friend's");
        var theirs = await factory.AddBookAsync(someoneElse.Id, title: "User sees: theirs");

        var books = await LibraryAsync(client);

        books.Should().ContainKey(shared).WhoseValue.Should().BeFalse();
        books.Should().ContainKey(mine).WhoseValue.Should().BeTrue();
        books.Should().ContainKey(friends).WhoseValue.Should().BeFalse();
        books.Should().NotContainKey(theirs);
    }

    [Theory]
    [InlineData(Whose.Shared, BookStatusEnum.Removed)]
    [InlineData(Whose.Mine, BookStatusEnum.Removed)]
    [InlineData(Whose.Mine, BookStatusEnum.Lost)]
    public async Task Library_HidesBooksAnAdminMarkedLostOrRemoved_EvenFromTheirOwner(Whose whose, BookStatusEnum adminStatus)
    {
        var (client, me) = await factory.LoginAsAsync();
        var bookId = await factory.AddBookAsync(whose == Whose.Mine ? me.Id : null, title: "Taken down", takenDown: adminStatus);

        var books = await LibraryAsync(client);

        books.Should().NotContainKey(bookId);
    }

    // ---- Favorites ----

    [Theory]
    [InlineData(Whose.Shared)]
    [InlineData(Whose.Mine)]
    [InlineData(Whose.FriendSharing)]
    public async Task Favorite_ABookICanSee_Works(Whose whose)
    {
        var (client, me) = await factory.LoginAsAsync();
        var bookId = await factory.AddBookAsync(await OwnerForAsync(whose, me), title: "Favorite me");

        var response = await client.PutAsync(FavoriteUrl(bookId), null, Ct);

        response.StatusCode.Should().Be(HttpStatusCode.Created, await response.Content.ReadAsStringAsync(Ct));
        (await FavoritesAsync(me.Id, bookId)).Should().Be(1);
    }

    [Theory]
    [InlineData(Whose.SomeoneElses, null)]
    [InlineData(Whose.FriendNotSharing, null)]
    [InlineData(Whose.Shared, BookStatusEnum.Removed)]
    [InlineData(Whose.Mine, BookStatusEnum.Removed)]
    public async Task Favorite_ABookICantSee_Is404_AndSavesNothing(Whose whose, BookStatusEnum? adminStatus)
    {
        var (client, me) = await factory.LoginAsAsync();
        var bookId = await factory.AddBookAsync(await OwnerForAsync(whose, me), title: "Can't favorite", takenDown: adminStatus);

        var response = await client.PutAsync(FavoriteUrl(bookId), null, Ct);

        response.StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await FavoritesAsync(me.Id, bookId)).Should().Be(0);
    }

    // ---- My reading state (#137) ----

    [Theory]
    [InlineData(Whose.Shared)]
    [InlineData(Whose.Mine)]
    [InlineData(Whose.FriendSharing)]
    public async Task ReadingState_OfABookICanSee_Works(Whose whose)
    {
        var (client, me) = await factory.LoginAsAsync();
        var bookId = await factory.AddBookAsync(await OwnerForAsync(whose, me), title: "Reading it");

        var response = await client.PutAsJsonAsync(ReadingStateUrl(bookId), new { state = (int)ReadingState.Reading }, Ct);

        response.StatusCode.Should().Be(HttpStatusCode.NoContent, await response.Content.ReadAsStringAsync(Ct));
        (await ReadingStatesAsync(me.Id, bookId)).Should().Be(1);
    }

    [Theory]
    [InlineData(Whose.SomeoneElses, null)]
    [InlineData(Whose.FriendNotSharing, null)]
    [InlineData(Whose.Shared, BookStatusEnum.Removed)]
    [InlineData(Whose.Mine, BookStatusEnum.Removed)]
    public async Task ReadingState_OfABookICantSee_Is404_AndSavesNothing(Whose whose, BookStatusEnum? adminStatus)
    {
        var (client, me) = await factory.LoginAsAsync();
        var bookId = await factory.AddBookAsync(await OwnerForAsync(whose, me), title: "Can't mark", takenDown: adminStatus);

        var response = await client.PutAsJsonAsync(ReadingStateUrl(bookId), new { state = (int)ReadingState.Reading }, Ct);

        response.StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await ReadingStatesAsync(me.Id, bookId)).Should().Be(0);
    }

    // ---- A book's reviews ----

    [Theory]
    [InlineData(Whose.Shared)]
    [InlineData(Whose.Mine)]
    [InlineData(Whose.FriendSharing)]
    public async Task BookReviews_OfABookICanSee_Work(Whose whose)
    {
        var (client, me) = await factory.LoginAsAsync();
        var bookId = await factory.AddBookAsync(await OwnerForAsync(whose, me), title: "Read my reviews");

        var response = await client.GetAsync(BookReviewsUrl(bookId), Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
    }

    [Theory]
    [InlineData(Whose.SomeoneElses, null)]
    [InlineData(Whose.FriendNotSharing, null)]
    [InlineData(Whose.Shared, BookStatusEnum.Removed)]
    [InlineData(Whose.Mine, BookStatusEnum.Removed)]
    public async Task BookReviews_OfABookICantSee_Are404(Whose whose, BookStatusEnum? adminStatus)
    {
        var (client, me) = await factory.LoginAsAsync();
        var bookId = await factory.AddBookAsync(await OwnerForAsync(whose, me), title: "Hidden reviews", takenDown: adminStatus);

        var response = await client.GetAsync(BookReviewsUrl(bookId), Ct);

        response.StatusCode.Should().Be(HttpStatusCode.NotFound);
    }

    [Fact]
    public async Task BookReviews_OfSomeonesOwnBook_Are404_ForAVisitor()
    {
        var owner = await factory.CreateUserAsync();
        var bookId = await factory.AddBookAsync(owner.Id, title: "Private shelf");
        using var visitor = factory.CreateClient();

        var response = await visitor.GetAsync(BookReviewsUrl(bookId), Ct);

        response.StatusCode.Should().Be(HttpStatusCode.NotFound);
    }

    [Theory]
    [InlineData(Whose.Shared)]
    [InlineData(Whose.Mine)]
    [InlineData(Whose.FriendSharing)]
    public async Task NewReview_OnABookICanSee_Works(Whose whose)
    {
        var (client, me) = await factory.LoginAsAsync();
        var bookId = await factory.AddBookAsync(await OwnerForAsync(whose, me), title: "Review me");

        var response = await client.PostAsJsonAsync(NewReviewUrl, ReviewBody(bookId), Ct);

        response.StatusCode.Should().Be(HttpStatusCode.Created, await response.Content.ReadAsStringAsync(Ct));
        (await ReviewsAsync(me.Id, bookId)).Should().Be(1);
    }

    [Theory]
    [InlineData(Whose.SomeoneElses, null)]
    [InlineData(Whose.FriendNotSharing, null)]
    [InlineData(Whose.Shared, BookStatusEnum.Removed)]
    [InlineData(Whose.Mine, BookStatusEnum.Removed)]
    public async Task NewReview_OnABookICantSee_Is404_AndSavesNothing(Whose whose, BookStatusEnum? adminStatus)
    {
        var (client, me) = await factory.LoginAsAsync();
        var bookId = await factory.AddBookAsync(await OwnerForAsync(whose, me), title: "Can't review", takenDown: adminStatus);

        var response = await client.PostAsJsonAsync(NewReviewUrl, ReviewBody(bookId), Ct);

        response.StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await ReviewsAsync(me.Id, bookId)).Should().Be(0);
    }

    // ---- Helpers ----

    // The API replaces userId with the logged-in user (see ReviewOwnershipTests)
    private static object ReviewBody(int bookId) =>
        new { userId = "replaced-by-the-api", bookId, reviewHeader = "Header", reviewText = "Text", ratingItem = new { rating = 7 } };

    private async Task<string?> OwnerForAsync(Whose whose, User me)
    {
        if (whose == Whose.Shared) return null;
        if (whose == Whose.Mine) return me.Id;
        var owner = await factory.CreateUserAsync();
        if (whose != Whose.SomeoneElses)
            await factory.BefriendAsync(owner, me, requesterShares: whose == Whose.FriendSharing);
        return owner.Id;
    }

    // Every book in the list: its id and its isMine flag
    private static async Task<Dictionary<int, bool>> LibraryAsync(HttpClient client)
    {
        var response = await client.GetAsync(LibraryUrl, Ct);
        response.StatusCode.Should().Be(HttpStatusCode.OK);
        using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync(Ct));
        return doc.RootElement.GetProperty("result").EnumerateArray().ToDictionary(
            b => b.GetProperty("bookId").GetInt32(),
            b => b.TryGetProperty("isMine", out var mine) && mine.GetBoolean());
    }

    private Task<int> FavoritesAsync(string userId, int bookId) => factory.WithDbAsync(db =>
        db.ReadingListItems.CountAsync(f => f.UserId == userId && f.BookId == bookId, Ct));

    private Task<int> ReadingStatesAsync(string userId, int bookId) => factory.WithDbAsync(db =>
        db.ReadingProgress.CountAsync(p => p.UserId == userId && p.BookId == bookId, Ct));

    private Task<int> ReviewsAsync(string userId, int bookId) => factory.WithDbAsync(db =>
        db.ReviewItems.CountAsync(r => r.UserId == userId && r.BookId == bookId, Ct));
}
