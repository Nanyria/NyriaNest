using AwesomeAssertions;
using Microsoft.EntityFrameworkCore;
using NyriaNest.Api.Tests.TestSupport;
using NyriaNest.Domain.Constants;
using NyriaNest.Domain.Enums;
using System.Net;
using System.Net.Http.Json;

namespace NyriaNest.Api.Tests.Api.Reviews;

/// <summary>
/// #50: admins moderate other people's reviews in admin routes, not in the own-things routes
/// (those stay own-only, see ReviewOwnershipTests):
/// remove a review (DELETE api/Book/reviews/{reviewId}). Removing only the rating went in #187:
/// the stars are part of the review now. Admins remove; they don't edit. Each needs a reason, which the review's author is told.
/// </summary>
public class AdminReviewModerationTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private const string Reason = "Spoilers in the review";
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

    // ---- Helpers ----

    private Task<HttpResponseMessage> RemoveReviewAsync(HttpClient client, int reviewId, string? reason) =>
        SendDeleteAsync(client, $"api/Book/reviews/{reviewId}", reason);

    private static Task<HttpResponseMessage> SendDeleteAsync(HttpClient client, string url, string? reason)
    {
        var request = new HttpRequestMessage(HttpMethod.Delete, url) { Content = JsonContent.Create(new { reason }) };
        return client.SendAsync(request, Ct);
    }

    private Task<bool> ReviewExists(int reviewId) => factory.WithDbAsync(db =>
        db.ReviewItems.AnyAsync(r => r.Id == reviewId, Ct));
}
