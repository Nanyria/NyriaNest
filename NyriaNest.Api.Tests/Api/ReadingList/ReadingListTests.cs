using AwesomeAssertions;
using Microsoft.EntityFrameworkCore;
using NyriaNest.Api.Tests.TestSupport;
using NyriaNest.Domain.Enums;
using System.Net;
using System.Text.Json;
using static NyriaNest.Api.Tests.TestSupport.ApiResponses;

namespace NyriaNest.Api.Tests.Api.ReadingList;

/// <summary>
/// Pins down how the reading list ("favorites") behaves today, through
/// GET api/UserActions/favorites, PUT favorite/{bookId} and DELETE unfavorite/{bookId},
/// so #116 can move the code into its own service without changing it.
/// #64: an empty list is an empty 200, and only a book I haven't started (To read) can be taken
/// off; a Reading or Read book stays (ReadingProgressTests: starting or finishing one adds it).
/// </summary>
public class ReadingListTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private const string ListUrl = "api/UserActions/favorites";
    private static string AddUrl(int bookId) => $"api/UserActions/favorite/{bookId}";
    private static string RemoveUrl(int bookId) => $"api/UserActions/unfavorite/{bookId}";
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task Add_PutsTheBookOnMyList_AndReturns201()
    {
        var (client, me) = await factory.LoginAsAsync();
        var bookId = await factory.AddBookAsync(title: "Dragon Tales");

        var response = await client.PutAsync(AddUrl(bookId), null, Ct);

        response.StatusCode.Should().Be(HttpStatusCode.Created);
        (await ResultOf(response)).GetProperty("bookId").GetInt32().Should().Be(bookId);
        (await BooksOnListOf(me.Id)).Should().Equal(bookId);
    }

    [Fact]
    public async Task Add_TheSameBookTwice_Returns409_AndKeepsOneEntry()
    {
        var (client, me) = await factory.LoginAsAsync();
        var bookId = await factory.AddBookAsync();
        await client.PutAsync(AddUrl(bookId), null, Ct);

        var again = await client.PutAsync(AddUrl(bookId), null, Ct);

        again.StatusCode.Should().Be(HttpStatusCode.Conflict);
        (await BooksOnListOf(me.Id)).Should().Equal(bookId);
    }

    [Fact]
    public async Task Add_ABookThatDoesntExist_Returns404()
    {
        var (client, me) = await factory.LoginAsAsync();

        var response = await client.PutAsync(AddUrl(999999), null, Ct);

        response.StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await BooksOnListOf(me.Id)).Should().BeEmpty();
    }

    [Fact]
    public async Task List_ShowsMyBooks_WithTheirTitlesAndGenres_AndOnlyMine()
    {
        var (client, _) = await factory.LoginAsAsync();
        var (otherClient, _) = await factory.LoginAsAsync();
        var mine = await factory.AddBookAsync(title: "Mine", setup: b => b.Genres = TestData.Genres(GenreEnums.Children, GenreEnums.Fantasy));
        var theirs = await factory.AddBookAsync(title: "Theirs");
        await client.PutAsync(AddUrl(mine), null, Ct);
        await otherClient.PutAsync(AddUrl(theirs), null, Ct);

        var response = await client.GetAsync(ListUrl, Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        var items = (await ResultOf(response)).EnumerateArray().ToList();
        items.Select(i => i.GetProperty("bookId").GetInt32()).Should().Equal(mine);
        items.Single().GetProperty("book").GetProperty("title").GetString().Should().Be("Mine");
        items.Single().GetProperty("book").GetProperty("genres").EnumerateArray().Select(g => (GenreEnums)g.GetInt32())
            .Should().BeEquivalentTo(new[] { GenreEnums.Children, GenreEnums.Fantasy });
    }

    // #64: an empty reading list isn't an error (it was a 404 "No favorites found" before)
    [Fact]
    public async Task List_WhenEmpty_Returns200_AndAnEmptyList()
    {
        var (client, _) = await factory.LoginAsAsync();

        var response = await client.GetAsync(ListUrl, Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        (await ResultOf(response)).EnumerateArray().Should().BeEmpty();
    }

    // A book I haven't marked, or set back to To read, can be taken off
    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task Remove_TakesTheBookOffMyList_AndReturns200(bool setBackToToRead)
    {
        var (client, me) = await factory.LoginAsAsync();
        var bookId = await factory.AddBookAsync();
        await client.PutAsync(AddUrl(bookId), null, Ct);
        if (setBackToToRead)
            await factory.AddReadingProgressAsync(bookId, me.Id, ReadingState.NotStarted);

        var response = await client.DeleteAsync(RemoveUrl(bookId), Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        (await BooksOnListOf(me.Id)).Should().BeEmpty();
    }

    // #64: a book I'm reading or have read stays on my list
    [Theory]
    [InlineData(ReadingState.Reading)]
    [InlineData(ReadingState.Read)]
    public async Task Remove_ABookImReadingOrHaveRead_Returns409_AndKeepsIt(ReadingState state)
    {
        var (client, me) = await factory.LoginAsAsync();
        var bookId = await factory.AddBookAsync();
        await client.PutAsync(AddUrl(bookId), null, Ct);
        await factory.AddReadingProgressAsync(bookId, me.Id, state);

        var response = await client.DeleteAsync(RemoveUrl(bookId), Ct);

        response.StatusCode.Should().Be(HttpStatusCode.Conflict);
        (await BooksOnListOf(me.Id)).Should().Equal(bookId);
    }

    // Someone else reading the same book doesn't lock it on my list
    [Fact]
    public async Task Remove_ABookSomeoneElseIsReading_StillWorks()
    {
        var (client, me) = await factory.LoginAsAsync();
        var other = await factory.CreateUserAsync();
        var bookId = await factory.AddBookAsync();
        await client.PutAsync(AddUrl(bookId), null, Ct);
        await factory.AddReadingProgressAsync(bookId, other.Id, ReadingState.Reading);

        var response = await client.DeleteAsync(RemoveUrl(bookId), Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        (await BooksOnListOf(me.Id)).Should().BeEmpty();
    }

    [Fact]
    public async Task Remove_ABookNotOnMyList_Returns404()
    {
        var (client, _) = await factory.LoginAsAsync();
        var bookId = await factory.AddBookAsync();

        var response = await client.DeleteAsync(RemoveUrl(bookId), Ct);

        response.StatusCode.Should().Be(HttpStatusCode.NotFound);
    }

    [Fact]
    public async Task Remove_OnlyTouchesMyList_NotSomeoneElses()
    {
        var (client, _) = await factory.LoginAsAsync();
        var (otherClient, other) = await factory.LoginAsAsync();
        var bookId = await factory.AddBookAsync();
        await otherClient.PutAsync(AddUrl(bookId), null, Ct);

        var response = await client.DeleteAsync(RemoveUrl(bookId), Ct);

        response.StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await BooksOnListOf(other.Id)).Should().Equal(bookId);
    }

    // ---- helpers ----

    private Task<List<int>> BooksOnListOf(string userId) => factory.WithDbAsync(db =>
        db.ReadingListItems.Where(f => f.UserId == userId).Select(f => f.BookId).ToListAsync(Ct));
}
