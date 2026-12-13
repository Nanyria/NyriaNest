using AwesomeAssertions;
using Microsoft.EntityFrameworkCore;
using NyriaNest.Api.Tests.TestSupport;
using NyriaNest.Domain.Constants;
using NyriaNest.Domain.Entities;
using System.Net;
using System.Net.Http.Json;

namespace NyriaNest.Api.Tests.Api.Reviews;

/// <summary>
/// Security finding 1 (#48): reviews and ratings are saved as the logged-in user
/// (taken from the token, not the body), and no one, not even an admin, can change
/// someone else's review here. The URLs are REST since #187, and the stars are part of
/// the review, so there is no separate rating endpoint.
/// </summary>
public class ReviewOwnershipTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;
    private static string ReviewUrl(int reviewId) => $"api/reviews/{reviewId}";

    [Fact]
    public async Task NewReview_IsSavedAsTheTokensUser_NotTheUserIdInTheBody()
    {
        var (client, me) = await factory.LoginAsAsync();
        var other = await factory.CreateUserAsync();
        var bookId = await factory.AddBookAsync();

        var response = await client.PostAsJsonAsync($"api/books/{bookId}/reviews", new
        {
            userId = other.Id, // trying to post as someone else
            reviewHeader = "Mine",
            reviewText = "Written by me",
            rating = 6,
        }, Ct);

        response.StatusCode.Should().Be(HttpStatusCode.Created);
        var author = await factory.WithDbAsync(db =>
            db.ReviewItems.Where(r => r.BookId == bookId).Select(r => r.UserId).SingleAsync(Ct));
        author.Should().Be(me.Id);
    }

    [Fact]
    public async Task EditReview_OfSomeoneElse_Returns403_AndLeavesItUnchanged()
    {
        var (client, _) = await factory.LoginAsAsync();
        var owner = await factory.CreateUserAsync();
        var reviewId = await AddReviewAsync(owner.Id, rating: 7);

        // The body even claims to be the owner: the token decides, not the body
        var response = await client.PutAsJsonAsync(ReviewUrl(reviewId), EditReviewBody(owner.Id), Ct);

        response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
        var saved = await factory.WithDbAsync(db =>
            db.ReviewItems.Where(r => r.Id == reviewId).Select(r => new { r.ReviewHeader, r.Rating }).SingleAsync(Ct));
        saved.ReviewHeader.Should().Be("Original");
        saved.Rating.Should().Be(7);
    }

    [Fact]
    public async Task DeleteReview_OfSomeoneElse_Returns403_AndKeepsIt()
    {
        var (client, _) = await factory.LoginAsAsync();
        var owner = await factory.CreateUserAsync();
        var reviewId = await AddReviewAsync(owner.Id);

        var response = await client.DeleteAsync(ReviewUrl(reviewId), Ct);

        response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
        (await factory.WithDbAsync(db => db.ReviewItems.AnyAsync(r => r.Id == reviewId, Ct))).Should().BeTrue();
    }

    [Theory]
    [InlineData(Roles.Admin, "PUT")]
    [InlineData(Roles.Admin, "DELETE")]
    [InlineData(Roles.SuperAdmin, "PUT")]
    [InlineData(Roles.SuperAdmin, "DELETE")]
    public async Task ReviewActions_OnSomeoneElsesReview_AsAdmin_Return403(string role, string method)
    {
        // These endpoints are own-things-only for every role. Admin moderation
        // of other people's reviews gets its own admin endpoints (#50).
        var (client, _) = await factory.LoginAsAsync(role);
        var owner = await factory.CreateUserAsync();
        var reviewId = await AddReviewAsync(owner.Id, rating: 7);
        using var request = new HttpRequestMessage(new HttpMethod(method), ReviewUrl(reviewId))
        {
            Content = JsonContent.Create(EditReviewBody(owner.Id))
        };

        var response = await client.SendAsync(request, Ct);

        response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
        (await factory.WithDbAsync(db => db.ReviewItems.AnyAsync(r => r.Id == reviewId && r.Rating == 7, Ct))).Should().BeTrue();
    }

    [Fact]
    public async Task EditAndDeleteReview_OfMyOwn_Works()
    {
        var (client, me) = await factory.LoginAsAsync();
        var reviewId = await AddReviewAsync(me.Id, rating: 7);

        var edit = await client.PutAsJsonAsync(ReviewUrl(reviewId), EditReviewBody(me.Id), Ct);
        var delete = await client.DeleteAsync(ReviewUrl(reviewId), Ct);

        edit.StatusCode.Should().Be(HttpStatusCode.OK);
        delete.StatusCode.Should().Be(HttpStatusCode.OK);
    }

    // A valid edit, with lower stars; the body even claims to be the owner (the token decides)
    private static object EditReviewBody(string userId) => new
    {
        userId,
        rating = 1,
        reviewHeader = "Changed",
        reviewText = "Changed",
    };

    private Task<int> AddReviewAsync(string userId, int? rating = null) => factory.AddReviewAsync(userId, rating);
}
