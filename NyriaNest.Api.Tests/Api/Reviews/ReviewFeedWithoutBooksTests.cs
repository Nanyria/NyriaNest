using AwesomeAssertions;
using Microsoft.EntityFrameworkCore;
using NyriaNest.Api.Tests.TestSupport;
using NyriaNest.Domain.Enums;
using System.Net;
using static NyriaNest.Api.Tests.TestSupport.ApiResponses;

namespace NyriaNest.Api.Tests.Api.Reviews;

/// <summary>
/// The feed's "No books I can get yet" (#194). Each test class has a database of its own, and
/// this one never adds a library book: in ReviewTests the library always has some, so
/// anyBooksToGet would always be true there. Taking the seeded one down changes only this
/// class's database.
/// </summary>
public class ReviewFeedWithoutBooksTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private const string FeedUrl = "api/reviews";
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    // My own books aren't books I can get. The model seeds one library book (AppDbContext,
    // HasData), so the library's books are taken down first.
    [Fact]
    public async Task Feed_WithOnlyMyOwnBooks_HasNoBooksToGet()
    {
        await factory.WithDbAsync(async db =>
        {
            foreach (var book in await db.Books.Where(b => b.OwnerId == null).ToListAsync(Ct))
                TestData.TakeDown(book, BookStatusEnum.Removed);
            await db.SaveChangesAsync(Ct);
        });
        var (client, me) = await factory.LoginAsAsync();
        await factory.AddBookAsync(me.Id, "Only mine");

        var page = await FeedAsync(client);

        page.GetProperty("items").EnumerateArray().Should().BeEmpty();
        page.GetProperty("anyBooksToGet").GetBoolean().Should().BeFalse();
    }

    [Fact]
    public async Task Feed_WithAFriendsSharedBook_HasBooksToGet_EvenWithoutReviews()
    {
        var (client, me) = await factory.LoginAsAsync();
        var friend = await factory.CreateUserAsync();
        await factory.BefriendAsync(friend, me);
        await factory.AddBookAsync(friend.Id, "Friends book");

        var page = await FeedAsync(client);

        page.GetProperty("items").EnumerateArray().Should().BeEmpty();
        page.GetProperty("anyBooksToGet").GetBoolean().Should().BeTrue();
    }

    private static async Task<System.Text.Json.JsonElement> FeedAsync(HttpClient client)
    {
        var response = await client.GetAsync(FeedUrl, Ct);
        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        return await ResultOf(response);
    }
}
