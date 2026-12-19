using AwesomeAssertions;
using Microsoft.EntityFrameworkCore;
using NyriaNest.Api.Tests.TestSupport;
using NyriaNest.Domain.Enums;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using static NyriaNest.Api.Tests.TestSupport.ApiResponses;

namespace NyriaNest.Api.Tests.Api.Reviews;

/// <summary>
/// #189: when an accepted friend writes a new review of a work I own a copy of, I'm told once,
/// on my copy with the lowest id, and the notification knows the review so the popup can open on it.
/// Removed and lost copies don't count. A rating without words and a reread count; an edit doesn't.
/// I can turn it off in Settings (on by default), stored as a notification preference.
/// </summary>
public class ReviewNotificationTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private const int FriendReviewed = (int)NotificationType.FriendReviewed;
    private const string SettingsUrl = "api/notifications/settings";
    private static string BookReviewsUrl(int bookId) => $"api/books/{bookId}/reviews";
    private static string ReviewUrl(int reviewId) => $"api/reviews/{reviewId}";
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    // Every test book is "Test book" by "Test Author", so they would all share one work
    private static string UniqueTitle() => $"Book {Guid.NewGuid():N}";

    // ---- who is told ----

    [Fact]
    public async Task FriendReviews_AWorkIOwn_TellsMeOnce_OnMyCopy_NamingThemAndTheBook_WithTheReview()
    {
        var (ownerClient, owner) = await factory.LoginAsAsync();
        var (friendClient, friend) = await factory.LoginAsAsync();
        await factory.BefriendAsync(owner, friend);
        var title = UniqueTitle();
        var myCopy = await factory.AddBookAsync(owner.Id, title: title);
        var sharedCopy = await factory.AddBookAsync(title: title);

        var response = await friendClient.PostAsJsonAsync(BookReviewsUrl(sharedCopy),
            new { rating = 8, reviewHeader = "Loved it", reviewText = "Spooky" }, Ct);

        response.StatusCode.Should().Be(HttpStatusCode.Created, await response.Content.ReadAsStringAsync(Ct));
        var item = (await FriendReviewedOf(ownerClient)).Should().ContainSingle().Subject;
        item.GetProperty("message").GetString().Should().Be($"{friend.UserName} reviewed {title}.");
        item.GetProperty("bookId").GetInt32().Should().Be(myCopy);
        item.GetProperty("bookTitle").GetString().Should().Be(title);
        item.GetProperty("relatedUserName").GetString().Should().Be(friend.UserName);
        item.GetProperty("reviewId").GetInt32().Should().Be(await LatestReviewOf(friend.Id));
        item.GetProperty("isRead").GetBoolean().Should().BeFalse();
    }

    [Fact]
    public async Task FriendReviews_WithARatingOnly_TellsMe()
    {
        var (ownerClient, owner) = await factory.LoginAsAsync();
        var (friendClient, friend) = await factory.LoginAsAsync();
        await factory.BefriendAsync(owner, friend);
        var myCopy = await factory.AddBookAsync(owner.Id, title: UniqueTitle());

        await PostReviewAsync(friendClient, myCopy, new { rating = 6 });

        (await FriendReviewedOf(ownerClient)).Should().ContainSingle()
            .Which.GetProperty("reviewId").GetInt32().Should().Be(await LatestReviewOf(friend.Id));
    }

    [Fact]
    public async Task FriendReviewsAgain_AReread_TellsMeAgain_WithTheNewReview()
    {
        var (ownerClient, owner) = await factory.LoginAsAsync();
        var (friendClient, friend) = await factory.LoginAsAsync();
        await factory.BefriendAsync(owner, friend);
        var myCopy = await factory.AddBookAsync(owner.Id, title: UniqueTitle());

        await PostReviewAsync(friendClient, myCopy, new { rating = 4, reviewHeader = "First read" });
        var firstReview = await LatestReviewOf(friend.Id);
        await PostReviewAsync(friendClient, myCopy, new { rating = 8, reviewHeader = "Second read" });
        var secondReview = await LatestReviewOf(friend.Id);

        (await FriendReviewedOf(ownerClient)).Select(n => n.GetProperty("reviewId").GetInt32())
            .Should().BeEquivalentTo([firstReview, secondReview]);
    }

    [Fact]
    public async Task FriendReviews_WhenIOwnTwoCopies_TellsMeOnce_OnMyLowestCopy()
    {
        var (ownerClient, owner) = await factory.LoginAsAsync();
        var (friendClient, friend) = await factory.LoginAsAsync();
        await factory.BefriendAsync(owner, friend);
        var title = UniqueTitle();
        var firstCopy = await factory.AddBookAsync(owner.Id, title: title);
        var secondCopy = await factory.AddBookAsync(owner.Id, title: title);

        await PostReviewAsync(friendClient, secondCopy, new { rating = 7 });

        (await FriendReviewedOf(ownerClient)).Should().ContainSingle()
            .Which.GetProperty("bookId").GetInt32().Should().Be(Math.Min(firstCopy, secondCopy));
    }

    [Fact]
    public async Task FriendReviews_WhenMyLowestCopyIsLost_UsesMyCopyThatIsStillThere()
    {
        var (ownerClient, owner) = await factory.LoginAsAsync();
        var (friendClient, friend) = await factory.LoginAsAsync();
        await factory.BefriendAsync(owner, friend);
        var title = UniqueTitle();
        await factory.AddBookAsync(owner.Id, title: title, takenDown: BookStatusEnum.Lost);
        var keptCopy = await factory.AddBookAsync(owner.Id, title: title);
        var sharedCopy = await factory.AddBookAsync(title: title);

        await PostReviewAsync(friendClient, sharedCopy, new { rating = 7 });

        (await FriendReviewedOf(ownerClient)).Should().ContainSingle()
            .Which.GetProperty("bookId").GetInt32().Should().Be(keptCopy);
    }

    // ---- who isn't told ----

    [Theory]
    [InlineData(BookStatusEnum.Lost)]
    [InlineData(BookStatusEnum.Removed)]
    public async Task FriendReviews_AWorkIOnlyHaveATakenDownCopyOf_DoesNotTellMe(BookStatusEnum takenDown)
    {
        var (ownerClient, owner) = await factory.LoginAsAsync();
        var (friendClient, friend) = await factory.LoginAsAsync();
        await factory.BefriendAsync(owner, friend);
        var title = UniqueTitle();
        await factory.AddBookAsync(owner.Id, title: title, takenDown: takenDown);
        var sharedCopy = await factory.AddBookAsync(title: title);

        await PostReviewAsync(friendClient, sharedCopy, new { rating = 7 });

        (await FriendReviewedOf(ownerClient)).Should().BeEmpty();
    }

    [Fact]
    public async Task SomeoneWhoIsNotMyFriend_Reviews_AWorkIOwn_DoesNotTellMe()
    {
        var (ownerClient, owner) = await factory.LoginAsAsync();
        var (strangerClient, _) = await factory.LoginAsAsync();
        var title = UniqueTitle();
        await factory.AddBookAsync(owner.Id, title: title);
        var sharedCopy = await factory.AddBookAsync(title: title);

        await PostReviewAsync(strangerClient, sharedCopy, new { rating = 7 });

        (await FriendReviewedOf(ownerClient)).Should().BeEmpty();
    }

    [Fact]
    public async Task SomeoneWhoseFriendRequestIsPending_Reviews_AWorkIOwn_DoesNotTellMe()
    {
        var (ownerClient, owner) = await factory.LoginAsAsync();
        var (requesterClient, requester) = await factory.LoginAsAsync();
        await factory.BefriendAsync(requester, owner, status: FriendshipStatus.Pending);
        var title = UniqueTitle();
        await factory.AddBookAsync(owner.Id, title: title);
        var sharedCopy = await factory.AddBookAsync(title: title);

        await PostReviewAsync(requesterClient, sharedCopy, new { rating = 7 });

        (await FriendReviewedOf(ownerClient)).Should().BeEmpty();
    }

    [Fact]
    public async Task FriendReviews_AWorkIDoNotOwn_DoesNotTellMe()
    {
        var (ownerClient, owner) = await factory.LoginAsAsync();
        var (friendClient, friend) = await factory.LoginAsAsync();
        await factory.BefriendAsync(owner, friend);
        await factory.AddBookAsync(owner.Id, title: UniqueTitle());
        var otherBook = await factory.AddBookAsync(title: UniqueTitle());

        await PostReviewAsync(friendClient, otherBook, new { rating = 7 });

        (await FriendReviewedOf(ownerClient)).Should().BeEmpty();
    }

    [Fact]
    public async Task FriendEditsTheirReview_DoesNotTellMeAgain()
    {
        var (ownerClient, owner) = await factory.LoginAsAsync();
        var (friendClient, friend) = await factory.LoginAsAsync();
        await factory.BefriendAsync(owner, friend);
        var myCopy = await factory.AddBookAsync(owner.Id, title: UniqueTitle());
        await PostReviewAsync(friendClient, myCopy, new { rating = 4, reviewHeader = "First thoughts" });
        var reviewId = await LatestReviewOf(friend.Id);

        var edit = await friendClient.PutAsJsonAsync(ReviewUrl(reviewId),
            new { userId = friend.Id, rating = 9, reviewHeader = "Changed my mind", reviewText = "Better" }, Ct);

        edit.StatusCode.Should().Be(HttpStatusCode.OK, await edit.Content.ReadAsStringAsync(Ct));
        (await FriendReviewedOf(ownerClient)).Should().ContainSingle();
    }

    // ---- turning it off in Settings ----

    [Fact]
    public async Task Settings_FriendReviewed_IsOnByDefault()
    {
        var (client, _) = await factory.LoginAsAsync();

        (await IsOnAsync(client, FriendReviewed)).Should().BeTrue();
    }

    [Fact]
    public async Task Settings_TurningFriendReviewedOff_StopsTheNotification_AndOnAgain_BringsItBack()
    {
        var (ownerClient, owner) = await factory.LoginAsAsync();
        var (friendClient, friend) = await factory.LoginAsAsync();
        await factory.BefriendAsync(owner, friend);
        var myCopy = await factory.AddBookAsync(owner.Id, title: UniqueTitle());

        await SetAsync(ownerClient, FriendReviewed, enabled: false);
        (await IsOnAsync(ownerClient, FriendReviewed)).Should().BeFalse();
        await PostReviewAsync(friendClient, myCopy, new { rating = 5, reviewHeader = "While off" });
        (await FriendReviewedOf(ownerClient)).Should().BeEmpty();

        await SetAsync(ownerClient, FriendReviewed, enabled: true);
        (await IsOnAsync(ownerClient, FriendReviewed)).Should().BeTrue();
        await PostReviewAsync(friendClient, myCopy, new { rating = 8, reviewHeader = "After" });
        (await FriendReviewedOf(ownerClient)).Should().ContainSingle()
            .Which.GetProperty("reviewId").GetInt32().Should().Be(await LatestReviewOf(friend.Id));
    }

    [Fact]
    public async Task Settings_TurningItOff_IsOnlyForMe()
    {
        var (turnedOffClient, _) = await factory.LoginAsAsync();
        var (otherClient, _) = await factory.LoginAsAsync();

        await SetAsync(turnedOffClient, FriendReviewed, enabled: false);

        (await IsOnAsync(otherClient, FriendReviewed)).Should().BeTrue();
    }

    [Fact]
    public async Task Settings_ATypeThatCannotBeTurnedOff_Returns400()
    {
        var (client, _) = await factory.LoginAsAsync();

        var response = await client.PutAsJsonAsync($"{SettingsUrl}/{(int)NotificationType.FriendRequestReceived}",
            new { enabled = false }, Ct);

        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
    }

    // ---- Helpers ----

    private static async Task PostReviewAsync(HttpClient client, int bookId, object body)
    {
        var response = await client.PostAsJsonAsync(BookReviewsUrl(bookId), body, Ct);
        response.StatusCode.Should().Be(HttpStatusCode.Created, await response.Content.ReadAsStringAsync(Ct));
    }

    private Task<int> LatestReviewOf(string userId) => factory.WithDbAsync(db =>
        db.ReviewItems.Where(r => r.UserId == userId).OrderByDescending(r => r.Id).Select(r => r.Id).FirstAsync(Ct));

    // The caller's FriendReviewed notifications, as the API returns them
    private static async Task<List<JsonElement>> FriendReviewedOf(HttpClient client)
    {
        var response = await client.GetAsync("api/notifications?pageSize=50", Ct);
        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        return (await ResultOf(response)).GetProperty("items").EnumerateArray()
            .Where(n => n.GetProperty("type").GetInt32() == FriendReviewed).ToList();
    }

    // The settings list the types that can be turned off, each with whether it's on
    private static async Task<bool> IsOnAsync(HttpClient client, int type)
    {
        var response = await client.GetAsync(SettingsUrl, Ct);
        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        return (await ResultOf(response)).EnumerateArray()
            .Single(s => s.GetProperty("type").GetInt32() == type).GetProperty("enabled").GetBoolean();
    }

    private static async Task SetAsync(HttpClient client, int type, bool enabled)
    {
        var response = await client.PutAsJsonAsync($"{SettingsUrl}/{type}", new { enabled }, Ct);
        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
    }
}
