using AwesomeAssertions;
using Microsoft.EntityFrameworkCore;
using NyriaNest.Api.Tests.TestSupport;
using NyriaNest.Domain.Constants;
using NyriaNest.Domain.Enums;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using static NyriaNest.Api.Tests.TestSupport.ApiResponses;

namespace NyriaNest.Api.Tests.Api.Reviews;

/// <summary>
/// Reviews and ratings (#187). They belong to the work: books with the same title and author
/// (case and extra spaces ignored) share them. A rating is in half stars, 1–10 (½–5 stars), and
/// is required; the heading and text are optional. A reader may review a work again (a reread):
/// only their latest rating counts in the average. Who may change whose review is covered in
/// ReviewOwnershipTests.
/// </summary>
public class ReviewTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private const string LibraryUrl = "api/Library";
    private static string UserReviewsUrl(string userName) => $"api/users/{userName}/reviews";
    private static string BookReviewsUrl(int bookId) => $"api/books/{bookId}/reviews";
    private static string ReviewUrl(int reviewId) => $"api/reviews/{reviewId}";
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    // Every test book is "Test book" by "Test Author", so they would all share one work: tests
    // that read a work's reviews or numbers give their books a title of their own
    private static string UniqueTitle() => $"Book {Guid.NewGuid():N}";

    // ---- create ----

    [Fact]
    public async Task Create_SavesTheReview_AndItsRating_AsMe_ForTheBooksWork_AndReturns201()
    {
        var (client, me) = await factory.LoginAsAsync();
        var bookId = await factory.AddBookAsync();

        var response = await client.PostAsJsonAsync(BookReviewsUrl(bookId),
            new { reviewHeader = "Loved it", reviewText = "Dragons everywhere", rating = 8 }, Ct);

        response.StatusCode.Should().Be(HttpStatusCode.Created);
        var saved = (await ReviewsOfAsync(me.Id)).Should().ContainSingle().Subject;
        saved.BookId.Should().Be(bookId);
        saved.WorkId.Should().Be(await factory.WorkOfAsync(bookId));
        saved.ReviewHeader.Should().Be("Loved it");
        saved.ReviewText.Should().Be("Dragons everywhere");
        saved.Rating.Should().Be(8);
    }

    [Fact]
    public async Task Create_WithOnlyStars_SavesARating_WithoutText()
    {
        var (client, me) = await factory.LoginAsAsync();
        var bookId = await factory.AddBookAsync();

        var response = await client.PostAsJsonAsync(BookReviewsUrl(bookId), new { rating = 9 }, Ct);

        response.StatusCode.Should().Be(HttpStatusCode.Created);
        var saved = (await ReviewsOfAsync(me.Id)).Single();
        saved.Rating.Should().Be(9);
        saved.ReviewHeader.Should().BeNull();
        saved.ReviewText.Should().BeNull();
    }

    // Changed in #187: stars are required, so a review without them is refused
    [Fact]
    public async Task Create_WithoutARating_Returns400_AndSavesNothing()
    {
        var (client, me) = await factory.LoginAsAsync();
        var bookId = await factory.AddBookAsync();

        var response = await client.PostAsJsonAsync(BookReviewsUrl(bookId), new { reviewHeader = "Fine", reviewText = "Just fine" }, Ct);

        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await ReviewsOfAsync(me.Id)).Should().BeEmpty();
    }

    [Theory]
    [InlineData(0)]
    [InlineData(11)]
    public async Task Create_WithARatingOutsideHalfToFiveStars_Returns400_AndSavesNothing(int rating)
    {
        var (client, me) = await factory.LoginAsAsync();
        var bookId = await factory.AddBookAsync();

        var response = await client.PostAsJsonAsync(BookReviewsUrl(bookId), new { rating }, Ct);

        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await ReviewsOfAsync(me.Id)).Should().BeEmpty();
    }

    [Theory]
    [InlineData(1)]  // ½ star, the lowest
    [InlineData(10)] // 5 stars
    public async Task Create_WithHalfAStar_OrFiveStars_IsSaved(int rating)
    {
        var (client, me) = await factory.LoginAsAsync();
        var bookId = await factory.AddBookAsync();

        var response = await client.PostAsJsonAsync(BookReviewsUrl(bookId), new { rating }, Ct);

        response.StatusCode.Should().Be(HttpStatusCode.Created);
        (await ReviewsOfAsync(me.Id)).Single().Rating.Should().Be(rating);
    }

    [Fact]
    public async Task Create_ForABookThatDoesntExist_Returns404_AndSavesNothing()
    {
        var (client, me) = await factory.LoginAsAsync();

        var response = await client.PostAsJsonAsync(BookReviewsUrl(999999), new { reviewHeader = "?", reviewText = "?", rating = 5 }, Ct);

        response.StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await ReviewsOfAsync(me.Id)).Should().BeEmpty();
    }

    // The latest rating is found by date, so the date is the server's, not the caller's
    [Fact]
    public async Task Create_SetsTheDateItself_IgnoringOneInTheBody()
    {
        var (client, me) = await factory.LoginAsAsync();
        var bookId = await factory.AddBookAsync();

        await client.PostAsJsonAsync(BookReviewsUrl(bookId), new { rating = 6, createdAt = DateTime.UtcNow.AddYears(-2) }, Ct);

        (await ReviewsOfAsync(me.Id)).Single().CreatedAt.Should().BeCloseTo(DateTime.UtcNow, TimeSpan.FromMinutes(1));
    }

    [Fact]
    public async Task Create_ASecondReviewOfTheSameWork_IsSaved_ForAReread()
    {
        var (client, me) = await factory.LoginAsAsync();
        var title = UniqueTitle();
        var firstCopy = await factory.AddBookAsync(title: title);
        var secondCopy = await factory.AddBookAsync(title: title);

        var first = await client.PostAsJsonAsync(BookReviewsUrl(firstCopy), new { rating = 4, reviewHeader = "First read" }, Ct);
        var second = await client.PostAsJsonAsync(BookReviewsUrl(secondCopy), new { rating = 8, reviewHeader = "Second read" }, Ct);

        first.StatusCode.Should().Be(HttpStatusCode.Created);
        second.StatusCode.Should().Be(HttpStatusCode.Created);
        var listed = (await ResultOf(await client.GetAsync(BookReviewsUrl(firstCopy), Ct))).EnumerateArray();
        listed.Select(r => r.GetProperty("reviewHeader").GetString()).Should().BeEquivalentTo("First read", "Second read");
        listed.Select(r => r.GetProperty("userId").GetString()).Should().AllBe(me.Id);
    }

    // ---- a user's reviews (#188): their user page, and my own list ----

    [Fact]
    public async Task UserReviews_ListOnlyThatUsersReviews_NewestFirst_WithTheirStarsAndWords()
    {
        var (client, _) = await factory.LoginAsAsync();
        var reviewer = await factory.CreateUserAsync();
        var someoneElse = await factory.CreateUserAsync();
        var older = await factory.AddReviewAsync(reviewer.Id, rating: 4, createdAt: DateTime.UtcNow.AddDays(-3), header: "Older", text: "Meh");
        var newer = await factory.AddReviewAsync(reviewer.Id, rating: 9, createdAt: DateTime.UtcNow.AddDays(-1), header: "Newer", text: "Wow");
        await factory.AddReviewAsync(someoneElse.Id, rating: 6);

        var response = await client.GetAsync(UserReviewsUrl(reviewer.UserName!), Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        var reviews = (await ResultOf(response)).EnumerateArray().ToList();
        reviews.Select(r => r.GetProperty("id").GetInt32()).Should().Equal(newer, older);
        reviews.Select(r => r.GetProperty("rating").GetInt32()).Should().Equal(9, 4);
        reviews.Select(r => r.GetProperty("reviewHeader").GetString()).Should().Equal("Newer", "Older");
        reviews.Select(r => r.GetProperty("reviewText").GetString()).Should().Equal("Wow", "Meh");
        reviews[0].GetProperty("createdAt").GetDateTime().Should().BeCloseTo(DateTime.UtcNow.AddDays(-1), TimeSpan.FromMinutes(1));
    }

    // My own list is the same call with my user name
    [Fact]
    public async Task UserReviews_WithMyOwnUserName_AreMyReviews()
    {
        var (client, me) = await factory.LoginAsAsync();
        var reviewId = await factory.AddReviewAsync(me.Id, rating: 7);

        var response = await client.GetAsync(UserReviewsUrl(me.UserName!), Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        (await ResultOf(response)).EnumerateArray().Select(r => r.GetProperty("id").GetInt32()).Should().Equal(reviewId);
    }

    // Changed in #188: the old api/UserActions/reviews answered 404 when there were none
    [Fact]
    public async Task UserReviews_WhenNone_AreAnEmptyList()
    {
        var (client, me) = await factory.LoginAsAsync();

        var response = await client.GetAsync(UserReviewsUrl(me.UserName!), Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        (await ResultOf(response)).EnumerateArray().Should().BeEmpty();
    }

    [Fact]
    public async Task UserReviews_OfAUserWhoDoesntExist_Returns404()
    {
        var (client, _) = await factory.LoginAsAsync();

        var response = await client.GetAsync(UserReviewsUrl($"nobody-{Guid.NewGuid():N}"), Ct);

        response.StatusCode.Should().Be(HttpStatusCode.NotFound);
    }

    // The user page's "Recent reviews" box shows only the latest few
    [Fact]
    public async Task UserReviews_WithTake_AreOnlyTheNewest()
    {
        var (client, _) = await factory.LoginAsAsync();
        var reviewer = await factory.CreateUserAsync();
        await factory.AddReviewAsync(reviewer.Id, rating: 2, createdAt: DateTime.UtcNow.AddDays(-3));
        var second = await factory.AddReviewAsync(reviewer.Id, rating: 4, createdAt: DateTime.UtcNow.AddDays(-2));
        var newest = await factory.AddReviewAsync(reviewer.Id, rating: 6, createdAt: DateTime.UtcNow.AddDays(-1));

        var response = await client.GetAsync($"{UserReviewsUrl(reviewer.UserName!)}?take=2", Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        (await ResultOf(response)).EnumerateArray().Select(r => r.GetProperty("id").GetInt32()).Should().Equal(newest, second);
    }

    // Rereads are rows of their own; the shared work id lets the list mark the later ones
    [Fact]
    public async Task UserReviews_HaveTheWorksTitleAndAuthor_AndItsId()
    {
        var (client, _) = await factory.LoginAsAsync();
        var reviewer = await factory.CreateUserAsync();
        var title = UniqueTitle();
        var bookId = await factory.AddBookAsync(title: title);
        await factory.AddReviewAsync(reviewer.Id, rating: 4, bookId: bookId, createdAt: DateTime.UtcNow.AddDays(-2));
        await factory.AddReviewAsync(reviewer.Id, rating: 8, bookId: bookId, createdAt: DateTime.UtcNow.AddDays(-1));

        var reviews = (await ResultOf(await client.GetAsync(UserReviewsUrl(reviewer.UserName!), Ct))).EnumerateArray().ToList();

        var workId = await factory.WorkOfAsync(bookId);
        reviews.Should().HaveCount(2).And.AllSatisfy(r =>
        {
            r.GetProperty("workId").GetInt32().Should().Be(workId);
            r.GetProperty("title").GetString().Should().Be(title);
            r.GetProperty("author").GetString().Should().Be("Test Author");
            r.GetProperty("bookId").GetInt32().Should().Be(bookId);
        });
    }

    // The review stays with its work when the copy goes: it's still listed, by the work's
    // title, but there's no book to open
    [Fact]
    public async Task UserReviews_OfADeletedCopy_KeepTheWorksTitle_WithoutABook()
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var (client, me) = await factory.LoginAsAsync();
        var title = UniqueTitle();
        var bookId = await factory.AddBookAsync(title: title);
        var reviewId = await factory.AddReviewAsync(me.Id, rating: 8, bookId: bookId);
        (await admin.DeleteAsync($"api/Book/{bookId}", Ct)).StatusCode.Should().Be(HttpStatusCode.OK);

        var review = (await ResultOf(await client.GetAsync(UserReviewsUrl(me.UserName!), Ct))).EnumerateArray().Single();

        review.GetProperty("id").GetInt32().Should().Be(reviewId);
        review.GetProperty("title").GetString().Should().Be(title);
        review.GetProperty("author").GetString().Should().Be("Test Author");
        review.GetProperty("bookId").ValueKind.Should().Be(JsonValueKind.Null);
    }

    // Everyone may see the review (it's about the work), but a copy the viewer can't see
    // isn't given away: no book id, so no popup
    [Fact]
    public async Task UserReviews_OfAPrivateCopy_ShowItsTitle_ButOnlyTheViewersWhoCanSeeItGetTheBook()
    {
        var (stranger, _) = await factory.LoginAsAsync();
        var (reviewerClient, reviewer) = await factory.LoginAsAsync();
        var title = UniqueTitle();
        var ownCopy = await factory.AddBookAsync(reviewer.Id, title: title);
        await factory.AddReviewAsync(reviewer.Id, rating: 6, bookId: ownCopy);

        var forStranger = (await ResultOf(await stranger.GetAsync(UserReviewsUrl(reviewer.UserName!), Ct))).EnumerateArray().Single();
        var forReviewer = (await ResultOf(await reviewerClient.GetAsync(UserReviewsUrl(reviewer.UserName!), Ct))).EnumerateArray().Single();

        forStranger.GetProperty("title").GetString().Should().Be(title);
        forStranger.GetProperty("bookId").ValueKind.Should().Be(JsonValueKind.Null);
        forReviewer.GetProperty("bookId").GetInt32().Should().Be(ownCopy);
    }

    // -- #193: a review opens any copy of the work the viewer can see --

    // The reviewed copy is private, but the viewer can see another copy of the same work: the
    // review opens that one, and keeps the reviewed copy's cover
    [Theory]
    [InlineData("friend")]
    [InlineData("own")]
    [InlineData("library")]
    public async Task UserReviews_OfACopyTheViewerCantSee_OpenAnotherCopyOfTheWork_ThatTheyCanSee(string whose)
    {
        var (client, me) = await factory.LoginAsAsync();
        var friend = await factory.CreateUserAsync();
        await factory.BefriendAsync(friend, me);
        var reviewer = await factory.CreateUserAsync();
        var title = UniqueTitle();
        var otherCopy = whose switch
        {
            "friend" => await factory.AddBookAsync(friend.Id, title),
            "own" => await factory.AddBookAsync(me.Id, title),
            _ => await factory.AddBookAsync(title: title),
        };
        var reviewedCopy = await factory.AddBookAsync(reviewer.Id, title, setup: b => b.CoverImagePath = "covers/reviewed.jpg");
        await factory.AddReviewAsync(reviewer.Id, rating: 8, bookId: reviewedCopy);

        var review = await UserReviewForAsync(client, reviewer.UserName!);

        review.GetProperty("bookId").GetInt32().Should().Be(otherCopy);
        review.GetProperty("coverImagePath").GetString().Should().Be("covers/reviewed.jpg");
    }

    // Only copies the viewer can't see: no book id, neither the reviewed copy's nor another
    // one's, but the cover still shows
    [Fact]
    public async Task UserReviews_WhenTheViewerCanSeeNoCopyOfTheWork_HaveNoBook_ButTheCover()
    {
        var (client, me) = await factory.LoginAsAsync();
        var stranger = await factory.CreateUserAsync();
        var friendWhoDoesntShare = await factory.CreateUserAsync();
        await factory.BefriendAsync(friendWhoDoesntShare, me, requesterShares: false);
        var reviewer = await factory.CreateUserAsync();
        var title = UniqueTitle();
        await factory.AddBookAsync(stranger.Id, title);
        await factory.AddBookAsync(friendWhoDoesntShare.Id, title);
        await factory.AddBookAsync(title: title, takenDown: BookStatusEnum.Lost);
        var reviewedCopy = await factory.AddBookAsync(reviewer.Id, title, setup: b => b.CoverImagePath = "covers/reviewed.jpg");
        await factory.AddReviewAsync(reviewer.Id, rating: 8, bookId: reviewedCopy);

        var review = await UserReviewForAsync(client, reviewer.UserName!);

        review.GetProperty("bookId").ValueKind.Should().Be(JsonValueKind.Null);
        review.GetProperty("coverImagePath").GetString().Should().Be("covers/reviewed.jpg");
    }

    // The reviewed copy is gone: the cover comes from another copy of the work, even one the
    // viewer can't open (only its picture is sent, never its id)
    [Fact]
    public async Task UserReviews_OfADeletedCopy_TakeTheCover_FromAnotherCopyOfTheWork()
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var (client, _) = await factory.LoginAsAsync();
        var stranger = await factory.CreateUserAsync();
        var reviewer = await factory.CreateUserAsync();
        var title = UniqueTitle();
        await factory.AddBookAsync(stranger.Id, title, setup: b => b.CoverImagePath = "covers/strangers.jpg");
        var reviewedCopy = await factory.AddBookAsync(title: title, setup: b => b.CoverImagePath = "covers/deleted.jpg");
        await factory.AddReviewAsync(reviewer.Id, rating: 8, bookId: reviewedCopy);
        (await admin.DeleteAsync($"api/Book/{reviewedCopy}", Ct)).StatusCode.Should().Be(HttpStatusCode.OK);

        var review = await UserReviewForAsync(client, reviewer.UserName!);

        review.GetProperty("bookId").ValueKind.Should().Be(JsonValueKind.Null);
        review.GetProperty("coverImagePath").GetString().Should().Be("covers/strangers.jpg");
    }

    // With several copies to open: the reviewed copy, then the viewer's own, then the library's
    // e-book, then a friend's, the lowest id first. Each case has the best copy and every copy
    // below it in that order. They're added from the last in the order to the first, so going by
    // the lowest id alone would pick the wrong one
    [Theory]
    [InlineData("reviewed")]
    [InlineData("own")]
    [InlineData("library")]
    [InlineData("friend")]
    public async Task UserReviews_OpenTheReviewedCopy_ThenMine_ThenTheLibrarysEbook_ThenAFriends(string best)
    {
        string[] order = ["reviewed", "own", "library", "friend"];
        var present = order[Array.IndexOf(order, best)..];
        var (client, me) = await factory.LoginAsAsync();
        var friend = await factory.CreateUserAsync();
        await factory.BefriendAsync(friend, me);
        var reviewer = await factory.CreateUserAsync();
        if (present.Contains("reviewed"))
            await factory.BefriendAsync(reviewer, me);
        var title = UniqueTitle();
        var copies = new Dictionary<string, int> { ["friend"] = await factory.AddBookAsync(friend.Id, title) };
        await factory.AddBookAsync(friend.Id, title);
        if (present.Contains("library"))
            copies["library"] = await factory.AddBookAsync(title: title);
        if (present.Contains("own"))
            copies["own"] = await factory.AddBookAsync(me.Id, title);
        copies["reviewed"] = await factory.AddBookAsync(reviewer.Id, title);
        await factory.AddReviewAsync(reviewer.Id, rating: 8, bookId: copies["reviewed"]);

        var review = await UserReviewForAsync(client, reviewer.UserName!);

        review.GetProperty("bookId").GetInt32().Should().Be(copies[best]);
    }

    // ---- a book's reviews ----

    [Fact]
    public async Task BookReviews_AreNewestFirst_WithTheReviewersAndTheirStars()
    {
        var (client, firstUser) = await factory.LoginAsAsync();
        var secondUser = await factory.CreateUserAsync();
        var bookId = await factory.AddBookAsync(title: UniqueTitle());
        var older = await factory.AddReviewAsync(firstUser.Id, rating: 3, bookId: bookId, createdAt: DateTime.UtcNow.AddDays(-2), header: "Older");
        var newer = await factory.AddReviewAsync(secondUser.Id, rating: 10, bookId: bookId, createdAt: DateTime.UtcNow, header: "Newer");

        var response = await client.GetAsync(BookReviewsUrl(bookId), Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        var reviews = (await ResultOf(response)).EnumerateArray().ToList();
        reviews.Select(r => r.GetProperty("id").GetInt32()).Should().Equal(newer, older);
        reviews.Select(r => r.GetProperty("reviewHeader").GetString()).Should().Equal("Newer", "Older");
        reviews.Select(r => r.GetProperty("userName").GetString()).Should().Equal(secondUser.UserName, firstUser.UserName);
        reviews.Select(r => r.GetProperty("userId").GetString()).Should().Equal(secondUser.Id, firstUser.Id);
        reviews.Select(r => r.GetProperty("rating").GetInt32()).Should().Equal(10, 3);
    }

    [Fact]
    public async Task BookReviews_ForABookThatDoesntExist_Returns404()
    {
        var (client, _) = await factory.LoginAsAsync();

        var response = await client.GetAsync(BookReviewsUrl(999999), Ct);

        response.StatusCode.Should().Be(HttpStatusCode.NotFound);
    }

    [Fact]
    public async Task BookReviews_OfOneCopy_ShowTheReviewsOfEveryCopyOfTheWork()
    {
        var (client, _) = await factory.LoginAsAsync();
        var reviewer = await factory.CreateUserAsync();
        var title = UniqueTitle();
        var reviewed = await factory.AddBookAsync(title: title);
        var otherCopy = await factory.AddBookAsync(title: $"  {title.ToUpperInvariant()} ", setup: b => b.Author = " test   AUTHOR");
        var reviewId = await factory.AddReviewAsync(reviewer.Id, rating: 7, bookId: reviewed);

        var response = await client.GetAsync(BookReviewsUrl(otherCopy), Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        (await ResultOf(response)).EnumerateArray().Select(r => r.GetProperty("id").GetInt32()).Should().Equal(reviewId);
    }

    // ---- works ----

    [Fact]
    public async Task Books_WithTheSameTitleAndAuthor_IgnoringCaseAndSpaces_ShareAWork()
    {
        var title = UniqueTitle();
        var first = await factory.AddBookAsync(title: title);
        var second = await factory.AddBookAsync(title: $" {title.ToUpperInvariant()}  ", setup: b => b.Author = "TEST  Author ");

        (await factory.WorkOfAsync(second)).Should().Be(await factory.WorkOfAsync(first));
    }

    [Fact]
    public async Task Books_WithTheSameTitle_ButAnotherAuthor_AreDifferentWorks()
    {
        var title = UniqueTitle();
        var first = await factory.AddBookAsync(title: title);
        var second = await factory.AddBookAsync(title: title, setup: b => b.Author = "Someone Else");

        (await factory.WorkOfAsync(second)).Should().NotBe(await factory.WorkOfAsync(first));
    }

    // ---- editing and deleting my review ----

    [Fact]
    public async Task Edit_OfMyOwnReview_ChangesTheStarsAndTheText()
    {
        var (client, me) = await factory.LoginAsAsync();
        var reviewId = await factory.AddReviewAsync(me.Id, rating: 5);

        var response = await client.PutAsJsonAsync(ReviewUrl(reviewId), new { rating = 9, reviewHeader = "Better", reviewText = "On second thought" }, Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        var saved = (await ReviewsOfAsync(me.Id)).Single();
        saved.Rating.Should().Be(9);
        saved.ReviewHeader.Should().Be("Better");
        saved.ReviewText.Should().Be("On second thought");
    }

    [Theory]
    [InlineData(null)]
    [InlineData(0)]
    [InlineData(11)]
    public async Task Edit_WithoutARating_OrOutsideOneToTen_Returns400_AndKeepsIt(int? rating)
    {
        var (client, me) = await factory.LoginAsAsync();
        var reviewId = await factory.AddReviewAsync(me.Id, rating: 5);

        var response = await client.PutAsJsonAsync(ReviewUrl(reviewId), new { rating, reviewHeader = "Changed" }, Ct);

        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        var saved = (await ReviewsOfAsync(me.Id)).Single();
        saved.Rating.Should().Be(5);
        saved.ReviewHeader.Should().Be("Original");
    }

    // Reviews from before #187 may have text and no stars; editing one gives it stars
    [Fact]
    public async Task Edit_OfAnOldReviewWithoutStars_AddsThem()
    {
        var (client, me) = await factory.LoginAsAsync();
        var reviewId = await factory.AddReviewAsync(me.Id, rating: null);

        var response = await client.PutAsJsonAsync(ReviewUrl(reviewId), new { rating = 7, reviewHeader = "Original", reviewText = "Original text" }, Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        (await ReviewsOfAsync(me.Id)).Single().Rating.Should().Be(7);
    }

    [Fact]
    public async Task Delete_OfMyOwnReview_RemovesIt_WithItsStars()
    {
        var (client, me) = await factory.LoginAsAsync();
        var reviewId = await factory.AddReviewAsync(me.Id, rating: 6);

        var response = await client.DeleteAsync(ReviewUrl(reviewId), Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        (await ReviewsOfAsync(me.Id)).Should().BeEmpty();
    }

    // ---- the work's average and number of ratings ----

    [Fact]
    public async Task Library_ShowsTheWorksAverage_AndNumberOfRatings_OnEveryCopy_CountingEachReadersLatestRating()
    {
        var (client, _) = await factory.LoginAsAsync();
        var rereader = await factory.CreateUserAsync();
        var other = await factory.CreateUserAsync();
        var oldReviewer = await factory.CreateUserAsync();
        var title = UniqueTitle();
        var firstCopy = await factory.AddBookAsync(title: title);
        var secondCopy = await factory.AddBookAsync(title: title);
        await factory.AddReviewAsync(rereader.Id, rating: 2, bookId: firstCopy, createdAt: DateTime.UtcNow.AddDays(-3));
        await factory.AddReviewAsync(rereader.Id, rating: 10, bookId: secondCopy, createdAt: DateTime.UtcNow.AddDays(-1));
        await factory.AddReviewAsync(other.Id, rating: 6, bookId: firstCopy);
        await factory.AddReviewAsync(oldReviewer.Id, rating: null, bookId: firstCopy); // text only, from before #187

        var library = await LibraryAsync(client);

        foreach (var copy in new[] { firstCopy, secondCopy })
        {
            var entry = library[copy];
            entry.GetProperty("averageRating").GetDouble().Should().Be(8); // (10 + 6) / 2, in half stars
            entry.GetProperty("ratingCount").GetInt32().Should().Be(2);
        }
    }

    [Fact]
    public async Task Library_ABookWithoutRatings_HasNoAverage_AndNoRatings()
    {
        var (client, _) = await factory.LoginAsAsync();
        var bookId = await factory.AddBookAsync(title: UniqueTitle());

        var entry = (await LibraryAsync(client))[bookId];

        entry.GetProperty("averageRating").ValueKind.Should().Be(JsonValueKind.Null);
        entry.GetProperty("ratingCount").GetInt32().Should().Be(0);
    }

    // ---- when a book changes ----

    [Fact]
    public async Task Renaming_ABook_MovesItToItsNewWork_AndTheReviewsStayWithTheOldOne()
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var reviewer = await factory.CreateUserAsync();
        var title = UniqueTitle();
        var renamed = await factory.AddBookAsync(title: title);
        var stays = await factory.AddBookAsync(title: title);
        var reviewId = await factory.AddReviewAsync(reviewer.Id, rating: 8, bookId: renamed);

        var response = await admin.PutAsJsonAsync($"api/Book/{renamed}", EditBody(UniqueTitle()), Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        (await factory.WorkOfAsync(renamed)).Should().NotBe(await factory.WorkOfAsync(stays));
        (await ReviewIdsOfAsync(admin, stays)).Should().Equal(reviewId);
        (await ReviewIdsOfAsync(admin, renamed)).Should().BeEmpty();
    }

    [Fact]
    public async Task Renaming_ABook_ToAnotherBooksTitle_JoinsThatBooksWork()
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var target = await factory.AddBookAsync(title: UniqueTitle());
        var renamed = await factory.AddBookAsync(title: UniqueTitle());
        var targetTitle = await factory.WithDbAsync(db => db.Books.Where(b => b.BookId == target).Select(b => b.Title).SingleAsync(Ct));

        var response = await admin.PutAsJsonAsync($"api/Book/{renamed}", EditBody(targetTitle), Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        (await factory.WorkOfAsync(renamed)).Should().Be(await factory.WorkOfAsync(target));
    }

    // Reviews used to go with the book. Now they belong to the work, which stays when its last
    // copy goes, so a new copy of the same book shows them again.
    [Fact]
    public async Task Deleting_TheLastCopy_KeepsTheWorksReviews_ForTheNextCopy()
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var reviewer = await factory.CreateUserAsync();
        var title = UniqueTitle();
        var deleted = await factory.AddBookAsync(title: title);
        var reviewId = await factory.AddReviewAsync(reviewer.Id, rating: 8, bookId: deleted);

        var response = await admin.DeleteAsync($"api/Book/{deleted}", Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        var kept = (await ReviewsOfAsync(reviewer.Id)).Should().ContainSingle().Subject;
        kept.Id.Should().Be(reviewId);
        kept.BookId.Should().BeNull("the copy is gone; the review stays with the work");
        var nextCopy = await factory.AddBookAsync(title: title);
        (await ReviewIdsOfAsync(admin, nextCopy)).Should().Equal(reviewId);
    }

    // ---- the feed (#194): Discover > Reviews ----
    // The feed shows everyone's reviews of books I can get, so every test's books carry a tag
    // of their own in the title and the test searches for it (q), to leave out other tests' reviews

    [Fact]
    public async Task Feed_WhenLoggedOut_Returns401()
    {
        using var visitor = factory.CreateClient();

        var response = await visitor.GetAsync(FeedUrl, Ct);

        response.StatusCode.Should().Be(HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task Feed_GivesEachReview_ItsReviewer_TheWork_AndACopyICanGet()
    {
        var (client, _) = await factory.LoginAsAsync();
        var reviewer = await factory.CreateUserAsync();
        var tag = Tag();
        var bookId = await factory.AddBookAsync(title: $"Shape {tag}");
        var reviewId = await factory.AddReviewAsync(reviewer.Id, rating: 7, bookId: bookId, header: "Heading", text: "Words");

        var page = await FeedAsync(client, $"q={tag}");

        var review = page.GetProperty("items").EnumerateArray().Single();
        review.GetProperty("id").GetInt32().Should().Be(reviewId);
        review.GetProperty("workId").GetInt32().Should().Be(await factory.WorkOfAsync(bookId));
        review.GetProperty("title").GetString().Should().Be($"Shape {tag}");
        review.GetProperty("author").GetString().Should().Be("Test Author");
        review.GetProperty("bookId").GetInt32().Should().Be(bookId);
        review.TryGetProperty("coverImagePath", out _).Should().BeTrue();
        review.GetProperty("reviewHeader").GetString().Should().Be("Heading");
        review.GetProperty("reviewText").GetString().Should().Be("Words");
        review.GetProperty("rating").GetInt32().Should().Be(7);
        review.GetProperty("userId").GetString().Should().Be(reviewer.Id);
        review.GetProperty("userName").GetString().Should().Be(reviewer.UserName);
        review.TryGetProperty("profilePictureUrl", out _).Should().BeTrue();
        page.GetProperty("totalCount").GetInt32().Should().Be(1);
        page.GetProperty("anyBooksToGet").GetBoolean().Should().BeTrue();
    }

    // -- shows --

    [Fact]
    public async Task Feed_Shows_TheLibrarysEbooks_AndFriendsSharedEbooksAndPhysicalCopies_AlsoWhenLentOut()
    {
        var (client, me) = await factory.LoginAsAsync();
        var friend = await factory.CreateUserAsync();
        await factory.BefriendAsync(friend, me, requesterShares: true, requesterSharesEbooks: true);
        var reviewer = await factory.CreateUserAsync();
        var tag = Tag();
        var libraryEbook = await factory.AddBookAsync(title: $"Library {tag}");
        var friendsEbook = await factory.AddBookAsync(friend.Id, $"Friends ebook {tag}", type: BookTypeEnums.EBook);
        var friendsPaperback = await factory.AddBookAsync(friend.Id, $"Friends paperback {tag}");
        var friendsLentBook = await factory.AddLentBookAsync(friend.Id, title: $"Lent {tag}");
        var expected = new[]
        {
            await factory.AddReviewAsync(reviewer.Id, rating: 8, bookId: libraryEbook),
            await factory.AddReviewAsync(reviewer.Id, rating: 8, bookId: friendsEbook),
            await factory.AddReviewAsync(reviewer.Id, rating: 8, bookId: friendsPaperback),
            await factory.AddReviewAsync(reviewer.Id, rating: 8, bookId: friendsLentBook),
        };

        FeedIds(await FeedAsync(client, $"q={tag}")).Should().BeEquivalentTo(expected);
    }

    // Owning one copy leaves out only my copy: the friend's copy of the same work can be got,
    // and it's the one the review opens
    [Fact]
    public async Task Feed_ShowsAWorkIOwn_WhenAFriendSharesItToo_WithTheFriendsCopy()
    {
        var (client, me) = await factory.LoginAsAsync();
        var friend = await factory.CreateUserAsync();
        await factory.BefriendAsync(friend, me);
        var reviewer = await factory.CreateUserAsync();
        var title = $"Both own {Tag()}";
        var myCopy = await factory.AddBookAsync(me.Id, title);
        var friendsCopy = await factory.AddBookAsync(friend.Id, title);
        var reviewId = await factory.AddReviewAsync(reviewer.Id, rating: 8, bookId: myCopy);

        var review = (await FeedAsync(client, $"q={title}")).GetProperty("items").EnumerateArray().Single();

        review.GetProperty("id").GetInt32().Should().Be(reviewId);
        review.GetProperty("bookId").GetInt32().Should().Be(friendsCopy);
    }

    // #193: the same order as a user's reviews, without my own copies (the feed leaves them
    // out): the reviewed copy, then the library's e-book, then a friend's, the lowest id first.
    // Added from the last in the order to the first, as in the user's reviews test
    [Theory]
    [InlineData("reviewed")]
    [InlineData("library")]
    [InlineData("friend")]
    public async Task Feed_OpensTheReviewedCopy_ThenTheLibrarysEbook_ThenAFriends(string best)
    {
        string[] order = ["reviewed", "library", "friend"];
        var present = order[Array.IndexOf(order, best)..];
        var (client, me) = await factory.LoginAsAsync();
        var friend = await factory.CreateUserAsync();
        await factory.BefriendAsync(friend, me);
        var reviewer = await factory.CreateUserAsync();
        if (present.Contains("reviewed"))
            await factory.BefriendAsync(reviewer, me);
        var title = $"Order {Tag()}";
        var copies = new Dictionary<string, int> { ["friend"] = await factory.AddBookAsync(friend.Id, title) };
        await factory.AddBookAsync(friend.Id, title);
        if (present.Contains("library"))
            copies["library"] = await factory.AddBookAsync(title: title);
        copies["reviewed"] = await factory.AddBookAsync(reviewer.Id, title);
        await factory.AddReviewAsync(reviewer.Id, rating: 8, bookId: copies["reviewed"]);

        var review = (await FeedAsync(client, $"q={title}")).GetProperty("items").EnumerateArray().Single();

        review.GetProperty("bookId").GetInt32().Should().Be(copies[best]);
    }

    // -- doesn't show --

    [Fact]
    public async Task Feed_LeavesOut_PrivateCopies_FriendsWhoDontShare_LostCopies_AndMyOwnCopies()
    {
        var (client, me) = await factory.LoginAsAsync();
        var stranger = await factory.CreateUserAsync();
        var friendWhoDoesntShare = await factory.CreateUserAsync();
        await factory.BefriendAsync(friendWhoDoesntShare, me, requesterShares: false);
        var reviewer = await factory.CreateUserAsync();
        var tag = Tag();
        var strangersCopy = await factory.AddBookAsync(stranger.Id, $"Stranger {tag}");
        var notShared = await factory.AddBookAsync(friendWhoDoesntShare.Id, $"Not shared {tag}");
        var lost = await factory.AddBookAsync(title: $"Lost {tag}", takenDown: BookStatusEnum.Lost);
        var myOnlyCopy = await factory.AddBookAsync(me.Id, $"Mine {tag}");
        foreach (var bookId in new[] { strangersCopy, notShared, lost, myOnlyCopy })
            await factory.AddReviewAsync(reviewer.Id, rating: 8, bookId: bookId);

        FeedIds(await FeedAsync(client, $"q={tag}")).Should().BeEmpty();
    }

    [Fact]
    public async Task Feed_LeavesOut_MyOwnReviews()
    {
        var (client, me) = await factory.LoginAsAsync();
        var reviewer = await factory.CreateUserAsync();
        var tag = Tag();
        var bookId = await factory.AddBookAsync(title: $"Own review {tag}");
        await factory.AddReviewAsync(me.Id, rating: 8, bookId: bookId);
        var theirs = await factory.AddReviewAsync(reviewer.Id, rating: 8, bookId: bookId);

        FeedIds(await FeedAsync(client, $"q={tag}")).Should().Equal(theirs);
    }

    // -- full reviews and ratings only --

    [Fact]
    public async Task Feed_ShowsFullReviewsOnly_ByDefault_AndIncludeRatingsOnly_AddsReviewsWithoutWords()
    {
        var (client, _) = await factory.LoginAsAsync();
        var reviewer = await factory.CreateUserAsync();
        var tag = Tag();
        var bookId = await factory.AddBookAsync(title: $"Words {tag}");
        var full = await factory.AddReviewAsync(reviewer.Id, rating: 8, bookId: bookId, header: "Heading", text: "Text");
        var headingOnly = await factory.AddReviewAsync(reviewer.Id, rating: 8, bookId: bookId, header: "Heading", text: null);
        var textOnly = await factory.AddReviewAsync(reviewer.Id, rating: 8, bookId: bookId, header: null, text: "Text");
        var starsOnly = await factory.AddReviewAsync(reviewer.Id, rating: 8, bookId: bookId, header: null, text: null);
        var blankWords = await factory.AddReviewAsync(reviewer.Id, rating: 8, bookId: bookId, header: "  ", text: " ");

        FeedIds(await FeedAsync(client, $"q={tag}")).Should().BeEquivalentTo(new[] { full, headingOnly, textOnly });
        FeedIds(await FeedAsync(client, $"q={tag}&includeRatingsOnly=true"))
            .Should().BeEquivalentTo(new[] { full, headingOnly, textOnly, starsOnly, blankWords });
    }

    [Fact]
    public async Task Feed_NeverShows_AReviewWithNeitherStarsNorWords()
    {
        var (client, _) = await factory.LoginAsAsync();
        var reviewer = await factory.CreateUserAsync();
        var tag = Tag();
        var bookId = await factory.AddBookAsync(title: $"Empty {tag}");
        await factory.AddReviewAsync(reviewer.Id, rating: null, bookId: bookId, header: null, text: null);

        FeedIds(await FeedAsync(client, $"q={tag}&includeRatingsOnly=true")).Should().BeEmpty();
    }

    // -- books I've read --

    // Reading state is per copy, reviews per work: having read any copy of the work counts
    [Fact]
    public async Task Feed_HidesBooksIveRead_ByDefault_AlsoWhenIReadAnotherCopy_AndIncludeReadShowsThem()
    {
        var (client, me) = await factory.LoginAsAsync();
        var friend = await factory.CreateUserAsync();
        await factory.BefriendAsync(friend, me);
        var reviewer = await factory.CreateUserAsync();
        var tag = Tag();
        var readHere = await factory.AddBookAsync(title: $"Read here {tag}");
        await factory.AddReadingProgressAsync(readHere, me.Id, ReadingState.Read);
        var friendsCopy = await factory.AddBookAsync(friend.Id, $"Read my copy {tag}");
        var myCopy = await factory.AddBookAsync(me.Id, $"Read my copy {tag}");
        await factory.AddReadingProgressAsync(myCopy, me.Id, ReadingState.Read);
        var reading = await factory.AddBookAsync(title: $"Reading {tag}");
        await factory.AddReadingProgressAsync(reading, me.Id, ReadingState.Reading);
        var ofReadHere = await factory.AddReviewAsync(reviewer.Id, rating: 8, bookId: readHere);
        var ofReadMyCopy = await factory.AddReviewAsync(reviewer.Id, rating: 8, bookId: friendsCopy);
        var ofReading = await factory.AddReviewAsync(reviewer.Id, rating: 8, bookId: reading);

        FeedIds(await FeedAsync(client, $"q={tag}")).Should().Equal(ofReading);
        FeedIds(await FeedAsync(client, $"q={tag}&includeRead=true"))
            .Should().BeEquivalentTo(new[] { ofReadHere, ofReadMyCopy, ofReading });
    }

    // -- sorts and paging --

    [Theory]
    [InlineData("")]
    [InlineData("&sort=rating")]
    public async Task Feed_TopRated_IsTheDefault_HighestFirst_ThenNewest_WithNoRatingLast(string sort)
    {
        var (client, _) = await factory.LoginAsAsync();
        var reviewer = await factory.CreateUserAsync();
        var tag = Tag();
        var bookId = await factory.AddBookAsync(title: $"Top {tag}");
        var sixNewer = await factory.AddReviewAsync(reviewer.Id, rating: 6, bookId: bookId, createdAt: DateTime.UtcNow.AddDays(-1));
        var tenOldest = await factory.AddReviewAsync(reviewer.Id, rating: 10, bookId: bookId, createdAt: DateTime.UtcNow.AddDays(-3));
        var sixOlder = await factory.AddReviewAsync(reviewer.Id, rating: 6, bookId: bookId, createdAt: DateTime.UtcNow.AddDays(-2));
        var noRatingNewest = await factory.AddReviewAsync(reviewer.Id, rating: null, bookId: bookId, createdAt: DateTime.UtcNow);

        FeedIds(await FeedAsync(client, $"q={tag}{sort}")).Should().Equal(tenOldest, sixNewer, sixOlder, noRatingNewest);
    }

    [Fact]
    public async Task Feed_NewestFirst_GoesByDate()
    {
        var (client, _) = await factory.LoginAsAsync();
        var reviewer = await factory.CreateUserAsync();
        var tag = Tag();
        var bookId = await factory.AddBookAsync(title: $"Newest {tag}");
        var middle = await factory.AddReviewAsync(reviewer.Id, rating: 10, bookId: bookId, createdAt: DateTime.UtcNow.AddDays(-2));
        var newest = await factory.AddReviewAsync(reviewer.Id, rating: 2, bookId: bookId, createdAt: DateTime.UtcNow.AddDays(-1));
        var oldest = await factory.AddReviewAsync(reviewer.Id, rating: 6, bookId: bookId, createdAt: DateTime.UtcNow.AddDays(-3));

        FeedIds(await FeedAsync(client, $"q={tag}&sort=newest")).Should().Equal(newest, middle, oldest);
    }

    // A work's number of reviews counts each reader once, as on the Library cards: three
    // rereads by one reader are fewer than two readers
    [Fact]
    public async Task Feed_MostReviewed_PutsTheWorksWithTheMostReaders_First_ThenNewest()
    {
        var (client, _) = await factory.LoginAsAsync();
        var rereader = await factory.CreateUserAsync();
        var first = await factory.CreateUserAsync();
        var second = await factory.CreateUserAsync();
        var tag = Tag();
        var reread = await factory.AddBookAsync(title: $"Reread {tag}");
        var twoReaders = await factory.AddBookAsync(title: $"Two readers {tag}");
        var rereadOld = await factory.AddReviewAsync(rereader.Id, rating: 10, bookId: reread, createdAt: DateTime.UtcNow.AddDays(-3));
        var rereadMiddle = await factory.AddReviewAsync(rereader.Id, rating: 10, bookId: reread, createdAt: DateTime.UtcNow.AddDays(-2));
        var rereadNew = await factory.AddReviewAsync(rereader.Id, rating: 10, bookId: reread, createdAt: DateTime.UtcNow);
        var firstsReview = await factory.AddReviewAsync(first.Id, rating: 4, bookId: twoReaders, createdAt: DateTime.UtcNow.AddDays(-5));
        var secondsReview = await factory.AddReviewAsync(second.Id, rating: 4, bookId: twoReaders, createdAt: DateTime.UtcNow.AddDays(-4));

        FeedIds(await FeedAsync(client, $"q={tag}&sort=reviews"))
            .Should().Equal(secondsReview, firstsReview, rereadNew, rereadMiddle, rereadOld);
    }

    // The pager asks the server page by page: reviews that tie on every sort key must still
    // come in one order, or one could show on two pages and another on none
    [Theory]
    [InlineData("rating")]
    [InlineData("newest")]
    [InlineData("reviews")]
    public async Task Feed_PagingThroughReviewsThatTie_ShowsEachOneExactlyOnce(string sort)
    {
        var (client, _) = await factory.LoginAsAsync();
        var tag = Tag();
        var bookId = await factory.AddBookAsync(title: $"Ties {tag}");
        var sameTime = DateTime.UtcNow.AddHours(-1);
        var reviewIds = new List<int>();
        for (var i = 0; i < 5; i++)
        {
            var reviewer = await factory.CreateUserAsync();
            reviewIds.Add(await factory.AddReviewAsync(reviewer.Id, rating: 8, bookId: bookId, createdAt: sameTime));
        }

        var seen = new List<int>();
        for (var page = 1; page <= 3; page++)
        {
            var result = await FeedAsync(client, $"q={tag}&sort={sort}&pageSize=2&page={page}");
            result.GetProperty("totalCount").GetInt32().Should().Be(5);
            seen.AddRange(FeedIds(result));
        }

        seen.Should().HaveCount(5).And.OnlyHaveUniqueItems().And.BeEquivalentTo(reviewIds);
    }

    // -- genre --

    // Genres are on the copy: a review matches when any copy of its work that I can get has the genre
    [Theory]
    [InlineData(GenreEnums.Fiction, true)]
    [InlineData(GenreEnums.Fantasy, true)]
    [InlineData(GenreEnums.Horror, false)]
    public async Task Feed_Genre_MatchesAnyCopyOfTheWorkICanGet(GenreEnums genre, bool matches)
    {
        var (client, me) = await factory.LoginAsAsync();
        var friend = await factory.CreateUserAsync();
        await factory.BefriendAsync(friend, me);
        var reviewer = await factory.CreateUserAsync();
        var title = $"Genres {Tag()}";
        var libraryCopy = await factory.AddBookAsync(title: title, setup: b => b.Genres = TestData.Genres(GenreEnums.Fiction));
        await factory.AddBookAsync(friend.Id, title, setup: b => b.Genres = TestData.Genres(GenreEnums.Fantasy));
        var reviewId = await factory.AddReviewAsync(reviewer.Id, rating: 8, bookId: libraryCopy);

        var ids = FeedIds(await FeedAsync(client, $"q={title}&genre={(int)genre}"));

        if (matches) ids.Should().Equal(reviewId);
        else ids.Should().BeEmpty();
    }

    [Fact]
    public async Task Feed_Genre_IgnoresTheGenresOfMyOwnCopy()
    {
        var (client, me) = await factory.LoginAsAsync();
        var friend = await factory.CreateUserAsync();
        await factory.BefriendAsync(friend, me);
        var reviewer = await factory.CreateUserAsync();
        var title = $"My genre {Tag()}";
        await factory.AddBookAsync(me.Id, title, setup: b => b.Genres = TestData.Genres(GenreEnums.Horror));
        var friendsCopy = await factory.AddBookAsync(friend.Id, title, setup: b => b.Genres = TestData.Genres(GenreEnums.Fantasy));
        var reviewId = await factory.AddReviewAsync(reviewer.Id, rating: 8, bookId: friendsCopy);

        FeedIds(await FeedAsync(client, $"q={title}&genre={(int)GenreEnums.Horror}")).Should().BeEmpty();
        FeedIds(await FeedAsync(client, $"q={title}&genre={(int)GenreEnums.Fantasy}")).Should().Equal(reviewId);
    }

    // -- the other filters --

    [Fact]
    public async Task Feed_Search_LooksAtTheTitle_TheAuthor_AndTheReviewsWords_IgnoringCase()
    {
        var (client, _) = await factory.LoginAsAsync();
        var reviewer = await factory.CreateUserAsync();
        var tag = Tag();
        var byTitle = await factory.AddBookAsync(title: $"Title {tag}");
        var byAuthor = await factory.AddBookAsync(title: UniqueTitle(), setup: b => b.Author = $"Author {tag}");
        var byWords = await factory.AddBookAsync(title: UniqueTitle());
        var other = await factory.AddBookAsync(title: UniqueTitle());
        var expected = new[]
        {
            await factory.AddReviewAsync(reviewer.Id, rating: 8, bookId: byTitle),
            await factory.AddReviewAsync(reviewer.Id, rating: 8, bookId: byAuthor),
            await factory.AddReviewAsync(reviewer.Id, rating: 8, bookId: byWords, header: $"About {tag}", text: "Nice"),
            await factory.AddReviewAsync(reviewer.Id, rating: 8, bookId: byWords, header: null, text: $"Loved {tag}"),
        };
        await factory.AddReviewAsync(reviewer.Id, rating: 8, bookId: other);

        FeedIds(await FeedAsync(client, $"q={tag.ToUpperInvariant()}")).Should().BeEquivalentTo(expected);
    }

    // As on My reviews: "4" is 4 stars or more, "5" is 5 stars only; no rating never matches
    [Theory]
    [InlineData(5, new[] { 10 })]
    [InlineData(4, new[] { 10, 8 })]
    [InlineData(3, new[] { 10, 8, 7, 6 })]
    public async Task Feed_Rating_IsThatManyStarsOrMore_AndFiveIsFiveOnly(int stars, int[] expectedRatings)
    {
        var (client, _) = await factory.LoginAsAsync();
        var reviewer = await factory.CreateUserAsync();
        var tag = Tag();
        var bookId = await factory.AddBookAsync(title: $"Rating {tag}");
        foreach (var rating in new int?[] { 10, 8, 7, 6, 5, null })
            await factory.AddReviewAsync(reviewer.Id, rating: rating, bookId: bookId);

        var items = (await FeedAsync(client, $"q={tag}&rating={stars}")).GetProperty("items").EnumerateArray();

        items.Select(r => r.GetProperty("rating").GetInt32()).Should().BeEquivalentTo(expectedRatings);
    }

    // "Friends" are accepted friendships, whether or not they share their books with me
    [Fact]
    public async Task Feed_FromFriends_ShowsOnlyMyFriendsReviews_AndEveryoneIsTheDefault()
    {
        var (client, me) = await factory.LoginAsAsync();
        var friend = await factory.CreateUserAsync();
        await factory.BefriendAsync(me, friend, requesterShares: false);
        var stranger = await factory.CreateUserAsync();
        var pending = await factory.CreateUserAsync();
        await factory.BefriendAsync(pending, me, status: FriendshipStatus.Pending);
        var tag = Tag();
        var bookId = await factory.AddBookAsync(title: $"Friends {tag}");
        var friendsReview = await factory.AddReviewAsync(friend.Id, rating: 8, bookId: bookId);
        var strangersReview = await factory.AddReviewAsync(stranger.Id, rating: 8, bookId: bookId);
        var pendingsReview = await factory.AddReviewAsync(pending.Id, rating: 8, bookId: bookId);

        FeedIds(await FeedAsync(client, $"q={tag}&from=friends")).Should().Equal(friendsReview);
        FeedIds(await FeedAsync(client, $"q={tag}")).Should().BeEquivalentTo(new[] { friendsReview, strangersReview, pendingsReview });
    }

    // -- anyBooksToGet (false is in ReviewFeedWithoutBooksTests: here the library always has books) --

    [Fact]
    public async Task Feed_AnyBooksToGet_IsTrue_EvenWhenNoReviewMatches()
    {
        var (client, _) = await factory.LoginAsAsync();
        await factory.AddBookAsync(title: $"Something to get {Tag()}");

        var page = await FeedAsync(client, $"q={Tag()}");

        FeedIds(page).Should().BeEmpty();
        page.GetProperty("anyBooksToGet").GetBoolean().Should().BeTrue();
    }

    // ---- helpers ----

    private const string FeedUrl = "api/reviews";

    // A tag to put in the titles of one test's books, to search for
    private static string Tag() => "t" + Guid.NewGuid().ToString("N")[..10];

    private static async Task<JsonElement> FeedAsync(HttpClient client, string query)
    {
        var response = await client.GetAsync($"{FeedUrl}?{query}", Ct);
        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        return await ResultOf(response);
    }

    private static List<int> FeedIds(JsonElement page) =>
        page.GetProperty("items").EnumerateArray().Select(r => r.GetProperty("id").GetInt32()).ToList();

    // The only review on a user's reviews page, as the viewer sees it
    private static async Task<JsonElement> UserReviewForAsync(HttpClient viewer, string reviewerUserName) =>
        (await ResultOf(await viewer.GetAsync(UserReviewsUrl(reviewerUserName), Ct))).EnumerateArray().Single();

    private record SavedReview(int Id, int? BookId, int WorkId, string? ReviewHeader, string? ReviewText, int? Rating, DateTime CreatedAt);

    private Task<List<SavedReview>> ReviewsOfAsync(string userId) => factory.WithDbAsync(db =>
        db.ReviewItems.Where(r => r.UserId == userId)
            .Select(r => new SavedReview(r.Id, r.BookId, r.WorkId, r.ReviewHeader, r.ReviewText, r.Rating, r.CreatedAt))
            .ToListAsync(Ct));

    private static async Task<List<int>> ReviewIdsOfAsync(HttpClient client, int bookId)
    {
        var response = await client.GetAsync(BookReviewsUrl(bookId), Ct);
        response.StatusCode.Should().Be(HttpStatusCode.OK);
        return (await ResultOf(response)).EnumerateArray().Select(r => r.GetProperty("id").GetInt32()).ToList();
    }

    private static async Task<Dictionary<int, JsonElement>> LibraryAsync(HttpClient client)
    {
        var response = await client.GetAsync(LibraryUrl, Ct);
        response.StatusCode.Should().Be(HttpStatusCode.OK);
        return (await ResultOf(response)).EnumerateArray().ToDictionary(b => b.GetProperty("bookId").GetInt32());
    }

    // An admin's edit of a shared e-book, which needs no reason (AdminOwnedBookTests)
    private static object EditBody(string title) => new
    {
        title,
        author = "Test Author",
        bookDescription = "A description",
        publicationYear = 2020,
        coverImagePath = (string?)null,
        genres = new[] { GenreEnums.Fiction },
        bookType = BookTypeEnums.EBook,
        language = LanguageEnums.English,
        reason = (string?)null,
    };
}
