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
    private const string MyReviewsUrl = "api/UserActions/reviews";
    private const string LibraryUrl = "api/Library";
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

    // ---- my reviews ----

    [Fact]
    public async Task MyReviews_ListsOnlyMine()
    {
        var (client, _) = await factory.LoginAsAsync();
        var (otherClient, _) = await factory.LoginAsAsync();
        var mine = await factory.AddBookAsync(title: UniqueTitle());
        var theirs = await factory.AddBookAsync(title: UniqueTitle());
        await client.PostAsJsonAsync(BookReviewsUrl(mine), new { reviewHeader = "Mine", reviewText = "x", rating = 6 }, Ct);
        await otherClient.PostAsJsonAsync(BookReviewsUrl(theirs), new { reviewHeader = "Theirs", reviewText = "x", rating = 6 }, Ct);

        var response = await client.GetAsync(MyReviewsUrl, Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        var reviews = (await ResultOf(response)).EnumerateArray().ToList();
        reviews.Select(r => r.GetProperty("bookId").GetInt32()).Should().Equal(mine);
        reviews[0].GetProperty("rating").GetInt32().Should().Be(6);
    }

    // Like the reading list, no reviews is a 404 today, not an empty 200. Pinned so the
    // move doesn't change it by accident.
    [Fact]
    public async Task MyReviews_WhenNone_Returns404()
    {
        var (client, _) = await factory.LoginAsAsync();

        var response = await client.GetAsync(MyReviewsUrl, Ct);

        response.StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await response.Content.ReadAsStringAsync(Ct)).Should().Contain("No reviews found for this user.");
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

    // ---- helpers ----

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
