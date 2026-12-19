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
/// #50: admins moderate other people's reviews in admin routes, not in the own-things routes
/// (those stay own-only, see ReviewOwnershipTests):
/// remove a review (DELETE api/Book/reviews/{reviewId}). Removing only the rating went in #187:
/// the stars are part of the review now. Admins remove; they don't edit. Each needs a reason, which the review's author is told.
/// #190: readers report reviews (POST api/reviews/{reviewId}/reports), once each, with a reason. Admins see the
/// reviews with open reports (GET api/admin/reported-reviews) and keep (POST .../{reviewId}/keep) or remove each one.
/// </summary>
public class AdminReviewModerationTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private const string Reason = "Spoilers in the review";
    private const string ReportedUrl = "api/admin/reported-reviews";

    // The report reasons (ReviewReportReason): numbers, as the API sends enums
    private const int Spam = 1, RudeOrHurtful = 2, OffTopic = 3, Spoilers = 4, Other = 5;
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    // ---- Removing a review ----

    [Theory]
    [InlineData(Roles.Admin)]
    [InlineData(Roles.SuperAdmin)]
    public async Task An_admin_removes_someones_review_and_the_author_is_told_why(string role)
    {
        var (admin, _) = await factory.LoginAsAsync(role);
        var author = await factory.CreateUserAsync();
        var reviewId = await factory.AddReviewAsync(author.Id, rating: 7);

        var response = await RemoveReviewAsync(admin, reviewId, Reason);

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        (await ReviewExists(reviewId)).Should().BeFalse();
        var told = await factory.NotificationsOf(author.Id);
        told.Should().ContainSingle();
        told[0].Type.Should().Be(NotificationType.ReviewRemovedByAdmin);
        told[0].Message.Should().Contain(Reason);
    }

    [Theory]
    [InlineData(null)]
    [InlineData(" ")]
    public async Task Removing_a_review_without_a_reason_is_refused_and_keeps_it(string? reason)
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var author = await factory.CreateUserAsync();
        var reviewId = await factory.AddReviewAsync(author.Id);

        var response = await RemoveReviewAsync(admin, reviewId, reason);

        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await ReviewExists(reviewId)).Should().BeTrue();
        (await factory.NotificationsOf(author.Id)).Should().BeEmpty();
    }

    [Fact]
    public async Task Removing_a_review_that_doesnt_exist_is_404()
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);

        var response = await RemoveReviewAsync(admin, 999999, Reason);

        response.StatusCode.Should().Be(HttpStatusCode.NotFound);
    }

    // #190: since #187 a review outlives its copy (BookId null). The author is still told, with the work's title.
    [Fact]
    public async Task Removing_a_review_whose_copy_is_gone_still_tells_the_author_with_the_works_title()
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var author = await factory.CreateUserAsync();
        var title = $"Gone copy {Guid.NewGuid():N}";
        var bookId = await factory.AddBookAsync(title: title);
        var reviewId = await factory.AddReviewAsync(author.Id, rating: 6, bookId: bookId);
        (await admin.DeleteAsync($"api/Book/{bookId}", Ct)).StatusCode.Should().Be(HttpStatusCode.OK);

        var response = await RemoveReviewAsync(admin, reviewId, Reason);

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        (await ReviewExists(reviewId)).Should().BeFalse();
        var told = (await factory.NotificationsOf(author.Id))
            .Where(n => n.Type == NotificationType.ReviewRemovedByAdmin).Should().ContainSingle().Subject;
        told.Message.Should().Contain(title).And.Contain(Reason);
    }

    // ---- #190: reporting a review ----

    [Theory]
    [InlineData(Spam, null)]
    [InlineData(RudeOrHurtful, null)]
    [InlineData(OffTopic, "Not about the book")]
    [InlineData(Spoilers, null)]
    [InlineData(Other, "Something else")]
    public async Task A_reader_reports_someones_review_and_it_stays_visible(int reason, string? details)
    {
        var (reader, _) = await factory.LoginAsAsync();
        var author = await factory.CreateUserAsync();
        var reviewId = await factory.AddReviewAsync(author.Id, rating: 7);

        var response = await ReportAsync(reader, reviewId, reason, details);

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        var shown = await BookReviewAsync(reader, reviewId);
        shown.GetProperty("reportedByMe").GetBoolean().Should().BeTrue();
        (await factory.NotificationsOf(author.Id)).Should().BeEmpty("the writer isn't told about reports");
    }

    // In the book's reviews, on the writer's page and in Discover > Reviews
    [Fact]
    public async Task Only_the_reader_who_reported_sees_it_as_reported()
    {
        var (reader, _) = await factory.LoginAsAsync();
        var (other, _) = await factory.LoginAsAsync();
        var author = await factory.CreateUserAsync();
        var title = $"Reported {Guid.NewGuid():N}";
        var reviewId = await factory.AddReviewAsync(author.Id, rating: 6, bookId: await factory.AddBookAsync(title: title));
        await ShouldReportAsync(reader, reviewId);

        (await BookReviewAsync(other, reviewId)).GetProperty("reportedByMe").GetBoolean().Should().BeFalse();
        (await UserPageReviewAsync(reader, author.UserName!, reviewId)).GetProperty("reportedByMe").GetBoolean().Should().BeTrue();
        (await UserPageReviewAsync(other, author.UserName!, reviewId)).GetProperty("reportedByMe").GetBoolean().Should().BeFalse();
        (await FeedReviewAsync(reader, title, reviewId)).GetProperty("reportedByMe").GetBoolean().Should().BeTrue();
        (await FeedReviewAsync(other, title, reviewId)).GetProperty("reportedByMe").GetBoolean().Should().BeFalse();
    }

    [Fact]
    public async Task A_reader_can_report_a_review_only_once()
    {
        var (reader, _) = await factory.LoginAsAsync();
        var reviewId = await factory.AddReviewAsync((await factory.CreateUserAsync()).Id);
        await ShouldReportAsync(reader, reviewId);

        var again = await ReportAsync(reader, reviewId, Spam);

        again.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await ReportedRowAsync(reviewId)).GetProperty("reportCount").GetInt32().Should().Be(1);
    }

    [Fact]
    public async Task A_reader_cant_report_their_own_review()
    {
        var (reader, me) = await factory.LoginAsAsync();
        var reviewId = await factory.AddReviewAsync(me.Id);

        var response = await ReportAsync(reader, reviewId, Spam);

        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await ReportedRowOrNullAsync(reviewId)).Should().BeNull();
    }

    [Fact]
    public async Task Reporting_a_review_that_doesnt_exist_is_404()
    {
        var (reader, _) = await factory.LoginAsAsync();

        var response = await ReportAsync(reader, 999999, Spam);

        response.StatusCode.Should().Be(HttpStatusCode.NotFound);
    }

    // A reason from the list; text only needed for Other, and at most 300 characters
    [Theory]
    [InlineData(0, null)]
    [InlineData(99, null)]
    [InlineData(Other, null)]
    [InlineData(Other, " ")]
    [InlineData(Spam, "301")]
    public async Task A_report_without_a_valid_reason_is_refused(int reason, string? details)
    {
        var (reader, _) = await factory.LoginAsAsync();
        var reviewId = await factory.AddReviewAsync((await factory.CreateUserAsync()).Id);
        if (details == "301") details = new string('x', 301);

        var response = await ReportAsync(reader, reviewId, reason, details);

        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await ReportedRowOrNullAsync(reviewId)).Should().BeNull();
    }

    [Fact]
    public async Task Details_of_300_characters_are_fine()
    {
        var (reader, _) = await factory.LoginAsAsync();
        var reviewId = await factory.AddReviewAsync((await factory.CreateUserAsync()).Id);

        var response = await ReportAsync(reader, reviewId, Other, new string('x', 300));

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
    }

    // ---- #190: the admin list ----

    [Fact]
    public async Task The_list_shows_each_report_with_its_reason_text_reporter_and_date()
    {
        var (reader, me) = await factory.LoginAsAsync();
        var reviewId = await factory.AddReviewAsync((await factory.CreateUserAsync()).Id, rating: 4, text: "Rude text");
        await ShouldReportAsync(reader, reviewId, RudeOrHurtful, "Name calling");

        var row = await ReportedRowAsync(reviewId);

        row.GetProperty("review").GetProperty("reviewText").GetString().Should().Be("Rude text");
        row.GetProperty("reportCount").GetInt32().Should().Be(1);
        var report = row.GetProperty("reports").EnumerateArray().Should().ContainSingle().Subject;
        report.GetProperty("reason").GetInt32().Should().Be(RudeOrHurtful);
        report.GetProperty("details").GetString().Should().Be("Name calling");
        report.GetProperty("reporterUserName").GetString().Should().Be(me.UserName);
        report.GetProperty("createdAt").GetDateTime().Should().BeCloseTo(DateTime.UtcNow, TimeSpan.FromMinutes(1));
    }

    [Fact]
    public async Task The_list_has_the_most_reported_first_then_the_oldest()
    {
        var (first, _) = await factory.LoginAsAsync();
        var (second, _) = await factory.LoginAsAsync();
        var author = (await factory.CreateUserAsync()).Id;
        var olderOnce = await factory.AddReviewAsync(author);
        var newerOnce = await factory.AddReviewAsync(author);
        var twice = await factory.AddReviewAsync(author);
        await ShouldReportAsync(first, olderOnce);
        await ShouldReportAsync(first, newerOnce);
        await ShouldReportAsync(first, twice);
        await ShouldReportAsync(second, twice, OffTopic);

        var ids = (await ReportedRowsAsync()).Select(r => r.GetProperty("review").GetProperty("id").GetInt32())
            .Where(id => id == olderOnce || id == newerOnce || id == twice).ToList();

        ids.Should().Equal(twice, olderOnce, newerOnce);
    }

    // ---- #190: keep ----

    [Fact]
    public async Task Keeping_closes_the_reports_and_tells_nobody_but_others_can_report_it_again()
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var (reader, readerUser) = await factory.LoginAsAsync();
        var (other, _) = await factory.LoginAsAsync();
        var author = await factory.CreateUserAsync();
        var reviewId = await factory.AddReviewAsync(author.Id);
        await ShouldReportAsync(reader, reviewId);

        var response = await admin.PostAsync($"{ReportedUrl}/{reviewId}/keep", null, Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        (await ReviewExists(reviewId)).Should().BeTrue();
        (await ReportedRowOrNullAsync(reviewId)).Should().BeNull();
        (await factory.NotificationsOf(author.Id)).Should().BeEmpty();
        (await factory.NotificationsOf(readerUser.Id)).Should().BeEmpty();
        (await ReportAsync(reader, reviewId, Spam)).StatusCode.Should().Be(HttpStatusCode.BadRequest);
        await ShouldReportAsync(other, reviewId, OffTopic);
        (await ReportedRowAsync(reviewId)).GetProperty("reportCount").GetInt32().Should().Be(1);
    }

    [Fact]
    public async Task Keeping_a_review_that_doesnt_exist_is_404()
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);

        var response = await admin.PostAsync($"{ReportedUrl}/999999/keep", null, Ct);

        response.StatusCode.Should().Be(HttpStatusCode.NotFound);
    }

    // ---- #190: delete, through the existing admin delete ----

    [Fact]
    public async Task Removing_a_reported_review_tells_the_writer_not_the_reporters_and_takes_it_off_the_list()
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var (reader, readerUser) = await factory.LoginAsAsync();
        var author = await factory.CreateUserAsync();
        var reviewId = await factory.AddReviewAsync(author.Id, rating: 3);
        await ShouldReportAsync(reader, reviewId);

        var response = await RemoveReviewAsync(admin, reviewId, Reason);

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        (await ReviewExists(reviewId)).Should().BeFalse();
        (await ReportedRowOrNullAsync(reviewId)).Should().BeNull();
        (await factory.NotificationsOf(author.Id)).Should().ContainSingle()
            .Which.Type.Should().Be(NotificationType.ReviewRemovedByAdmin);
        (await factory.NotificationsOf(readerUser.Id)).Should().BeEmpty();
    }

    // ---- Who may ----

    [Fact]
    public async Task Without_a_token_is_401_and_a_regular_user_is_403_even_the_author()
    {
        var (author, me) = await factory.LoginAsAsync();
        var reviewId = await factory.AddReviewAsync(me.Id, rating: 7);
        using var anonymous = factory.CreateClient();

        var asAnonymous = await RemoveReviewAsync(anonymous, reviewId, Reason);
        var asAuthor = await RemoveReviewAsync(author, reviewId, Reason);

        asAnonymous.StatusCode.Should().Be(HttpStatusCode.Unauthorized);
        asAuthor.StatusCode.Should().Be(HttpStatusCode.Forbidden);
        (await ReviewExists(reviewId)).Should().BeTrue();
    }

    [Theory]
    [InlineData(Roles.Admin)]
    [InlineData(Roles.SuperAdmin)]
    public async Task Admins_can_report_too_and_it_is_on_the_list(string role)
    {
        var (admin, _) = await factory.LoginAsAsync(role);
        var reviewId = await factory.AddReviewAsync((await factory.CreateUserAsync()).Id);

        var response = await ReportAsync(admin, reviewId, Spam);

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        (await ReportedRowAsync(reviewId)).GetProperty("reportCount").GetInt32().Should().Be(1);
    }

    [Fact]
    public async Task Reporting_needs_a_token_and_the_list_and_keep_need_an_admin()
    {
        var (reader, _) = await factory.LoginAsAsync();
        var reviewId = await factory.AddReviewAsync((await factory.CreateUserAsync()).Id);
        using var anonymous = factory.CreateClient();

        (await ReportAsync(anonymous, reviewId, Spam)).StatusCode.Should().Be(HttpStatusCode.Unauthorized);
        (await anonymous.GetAsync(ReportedUrl, Ct)).StatusCode.Should().Be(HttpStatusCode.Unauthorized);
        (await anonymous.PostAsync($"{ReportedUrl}/{reviewId}/keep", null, Ct)).StatusCode
            .Should().Be(HttpStatusCode.Unauthorized);
        (await reader.GetAsync(ReportedUrl, Ct)).StatusCode.Should().Be(HttpStatusCode.Forbidden);
        (await reader.PostAsync($"{ReportedUrl}/{reviewId}/keep", null, Ct)).StatusCode
            .Should().Be(HttpStatusCode.Forbidden);
    }

    // ---- Helpers ----

    private Task<HttpResponseMessage> RemoveReviewAsync(HttpClient client, int reviewId, string? reason) =>
        SendDeleteAsync(client, $"api/Book/reviews/{reviewId}", reason);

    private static Task<HttpResponseMessage> SendDeleteAsync(HttpClient client, string url, string? reason)
    {
        var request = new HttpRequestMessage(HttpMethod.Delete, url) { Content = JsonContent.Create(new { reason }) };
        return client.SendAsync(request, Ct);
    }

    private static Task<HttpResponseMessage> ReportAsync(HttpClient client, int reviewId, int reason, string? details = null) =>
        client.PostAsJsonAsync($"api/reviews/{reviewId}/reports", new { reason, details }, Ct);

    private static async Task ShouldReportAsync(HttpClient client, int reviewId, int reason = Spam, string? details = null)
    {
        var response = await ReportAsync(client, reviewId, reason, details);
        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
    }

    /// <summary>The review as the book's review list shows it to <paramref name="client"/>.</summary>
    private async Task<JsonElement> BookReviewAsync(HttpClient client, int reviewId)
    {
        var bookId = await factory.WithDbAsync(db =>
            db.ReviewItems.Where(r => r.Id == reviewId).Select(r => r.BookId!.Value).SingleAsync(Ct));
        var response = await client.GetAsync($"api/books/{bookId}/reviews", Ct);
        response.StatusCode.Should().Be(HttpStatusCode.OK);
        return (await ResultOf(response)).EnumerateArray().Single(r => r.GetProperty("id").GetInt32() == reviewId);
    }

    private static async Task<JsonElement> UserPageReviewAsync(HttpClient client, string userName, int reviewId)
    {
        var response = await client.GetAsync($"api/users/{userName}/reviews", Ct);
        response.StatusCode.Should().Be(HttpStatusCode.OK);
        return (await ResultOf(response)).EnumerateArray().Single(r => r.GetProperty("id").GetInt32() == reviewId);
    }

    /// <summary>The review in Discover > Reviews, found by its book's title</summary>
    private static async Task<JsonElement> FeedReviewAsync(HttpClient client, string title, int reviewId)
    {
        var response = await client.GetAsync($"api/reviews?q={title}", Ct);
        response.StatusCode.Should().Be(HttpStatusCode.OK);
        return (await ResultOf(response)).GetProperty("items").EnumerateArray()
            .Single(r => r.GetProperty("id").GetInt32() == reviewId);
    }

    /// <summary>The admin list of reviews with open reports.</summary>
    private async Task<List<JsonElement>> ReportedRowsAsync()
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var response = await admin.GetAsync(ReportedUrl, Ct);
        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        return (await ResultOf(response)).EnumerateArray().ToList();
    }

    private async Task<JsonElement?> ReportedRowOrNullAsync(int reviewId)
    {
        var row = (await ReportedRowsAsync()).Where(r => r.GetProperty("review").GetProperty("id").GetInt32() == reviewId);
        return row.Any() ? row.Single() : null;
    }

    private async Task<JsonElement> ReportedRowAsync(int reviewId) =>
        (await ReportedRowOrNullAsync(reviewId)) ?? throw new InvalidOperationException($"Review {reviewId} isn't on the list");

    private Task<bool> ReviewExists(int reviewId) => factory.WithDbAsync(db =>
        db.ReviewItems.AnyAsync(r => r.Id == reviewId, Ct));
}
