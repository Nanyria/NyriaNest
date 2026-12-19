using AwesomeAssertions;
using Microsoft.EntityFrameworkCore;
using NyriaNest.Api.Tests.TestSupport;
using NyriaNest.Domain.Enums;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using static NyriaNest.Api.Tests.TestSupport.ApiResponses;

namespace NyriaNest.Api.Tests.Api.Reading;

/// <summary>
/// #137 and #179: one row per reader and book holds the reader's own state (Not started, Reading,
/// Read) and, for an e-book, where they stopped (the CFI, with how far in as a fallback).
/// - PUT api/Book/{id}/reading-state: set my state, for any book I can see. A book I haven't marked
///   is Not started; setting Not started again is how the state is cleared.
/// - GET / PUT api/Book/{id}/progress: my place in an e-book I can read. Only e-books have a place;
///   physical books have only the state.
/// - the Library list, My owned books and the reading list show my state and how far I've come
/// - #64: a book that becomes Reading or Read is put on my reading list, once (ReadingListTests has
///   the other half: only a To read book can be taken off it)
/// Who may use them is in BookVisibilityTests (the state) and BookCatalogueAndEpubTests (the place);
/// that the rows go with the book and the account is in BookDeleteTests, DeleteAccountTests and
/// UserAdminRulesTests.
/// </summary>
public class ReadingProgressTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private static string StateUrl(int bookId) => $"api/Book/{bookId}/reading-state";
    private static string ProgressUrl(int bookId) => $"api/Book/{bookId}/progress";
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    // ---- My state (#137) ----

    [Fact]
    public async Task State_CanBeSet_Changed_AndPutBackToNotStarted_InOneRow()
    {
        var (client, me) = await factory.LoginAsAsync();
        var bookId = await factory.AddBookAsync();

        (await SetStateAsync(client, bookId, ReadingState.Reading)).StatusCode.Should().Be(HttpStatusCode.NoContent);
        (await StatesOf(me.Id, bookId)).Should().Equal(ReadingState.Reading);
        (await BooksOnListOf(me.Id)).Should().Equal([bookId], "a book I start is put on my reading list (#64)");

        (await SetStateAsync(client, bookId, ReadingState.Read)).StatusCode.Should().Be(HttpStatusCode.NoContent);
        (await StatesOf(me.Id, bookId)).Should().Equal(ReadingState.Read);
        (await BooksOnListOf(me.Id)).Should().Equal([bookId], "it's on the list already: not added twice");

        (await SetStateAsync(client, bookId, ReadingState.NotStarted)).StatusCode.Should().Be(HttpStatusCode.NoContent);
        (await StatesOf(me.Id, bookId)).Should().Equal(ReadingState.NotStarted);
        (await BooksOnListOf(me.Id)).Should().Equal([bookId], "back to To read keeps it on the list; I can take it off myself");
    }

    // #64: a book I finish without having started it in the app goes on the list too
    [Fact]
    public async Task State_Read_OnABookNotOnMyList_PutsItOnTheList()
    {
        var (client, me) = await factory.LoginAsAsync();
        var bookId = await factory.AddBookAsync();

        (await SetStateAsync(client, bookId, ReadingState.Read)).StatusCode.Should().Be(HttpStatusCode.NoContent);

        (await BooksOnListOf(me.Id)).Should().Equal(bookId);
    }

    // #64: a book that's on my list already, bookmarked by hand, isn't added a second time
    [Fact]
    public async Task State_Reading_OnABookOnMyList_KeepsOneEntry()
    {
        var (client, me) = await factory.LoginAsAsync();
        var bookId = await factory.AddBookAsync();
        await factory.AddFavoriteAsync(bookId, me.Id);

        (await SetStateAsync(client, bookId, ReadingState.Reading)).StatusCode.Should().Be(HttpStatusCode.NoContent);

        (await BooksOnListOf(me.Id)).Should().Equal(bookId);
    }

    [Theory]
    [InlineData(-1)]
    [InlineData(3)]
    [InlineData(null)]
    public async Task State_ThatIsntNotStartedReadingOrRead_OrIsMissing_Returns400_AndSavesNothing(int? state)
    {
        var (client, me) = await factory.LoginAsAsync();
        var bookId = await factory.AddBookAsync();

        var response = await client.PutAsJsonAsync(StateUrl(bookId), new { state }, Ct);

        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await StatesOf(me.Id, bookId)).Should().BeEmpty();
        (await BooksOnListOf(me.Id)).Should().BeEmpty();
    }

    // ---- My place in an e-book (#179) ----

    [Fact]
    public async Task Place_IsSaved_AndGivenBack_AndASecondSaveUpdatesTheSameRow()
    {
        var (client, me) = await factory.LoginAsAsync();
        var bookId = await AddEbookWithFileAsync();

        (await client.GetAsync(ProgressUrl(bookId), Ct)).StatusCode.Should().Be(HttpStatusCode.NoContent, "nothing is saved yet");

        (await SavePlaceAsync(client, bookId, "epubcfi(/6/4!/4/2/1:0)", 0.25)).StatusCode.Should().Be(HttpStatusCode.NoContent);
        await PlaceShouldBe(client, bookId, "epubcfi(/6/4!/4/2/1:0)", 0.25);

        (await SavePlaceAsync(client, bookId, "epubcfi(/6/8!/4/2/1:0)", 0.5)).StatusCode.Should().Be(HttpStatusCode.NoContent);
        await PlaceShouldBe(client, bookId, "epubcfi(/6/8!/4/2/1:0)", 0.5);
        (await StatesOf(me.Id, bookId)).Should().HaveCount(1, "a second save updates the row, it doesn't add one");
    }

    [Fact]
    public async Task Place_OfTwoReaders_OfTheSameBook_AreKeptApart()
    {
        var (first, _) = await factory.LoginAsAsync();
        var (second, _) = await factory.LoginAsAsync();
        var bookId = await AddEbookWithFileAsync();

        await SavePlaceAsync(first, bookId, "epubcfi(/6/2!/4/2/1:0)", 0.1);
        await SavePlaceAsync(second, bookId, "epubcfi(/6/20!/4/2/1:0)", 0.9);

        await PlaceShouldBe(first, bookId, "epubcfi(/6/2!/4/2/1:0)", 0.1);
        await PlaceShouldBe(second, bookId, "epubcfi(/6/20!/4/2/1:0)", 0.9);
    }

    [Theory]
    [InlineData("epubcfi(/6/4!/4/2/1:0)", -0.1)]
    [InlineData("epubcfi(/6/4!/4/2/1:0)", 1.1)]
    [InlineData("", 0.5)]
    [InlineData(null, 0.5)]
    [InlineData("long", 0.5)] // over 500 characters, made below
    public async Task Place_WithAFractionOutside0To1_OrNoCfi_OrATooLongOne_Returns400_AndSavesNothing(string? cfi, double fraction)
    {
        var (client, me) = await factory.LoginAsAsync();
        var bookId = await AddEbookWithFileAsync();
        if (cfi == "long")
            cfi = "epubcfi(/6/4!/4/2/1:0)" + new string('x', 500);

        var response = await SavePlaceAsync(client, bookId, cfi, fraction);

        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await StatesOf(me.Id, bookId)).Should().BeEmpty();
        (await BooksOnListOf(me.Id)).Should().BeEmpty();
    }

    // ---- The state and the place share the row. Saving a place on a book that's Not started makes it
    //      Reading (the reader saves the place as soon as the book opens); it never changes Read. ----

    [Fact]
    public async Task SavingMyPlace_OnABookThatsNotStarted_MakesItReading()
    {
        var (client, me) = await factory.LoginAsAsync();
        var bookId = await AddEbookWithFileAsync();

        await SavePlaceAsync(client, bookId, "epubcfi(/6/4!/4/2/1:0)", 0);
        (await StatesOf(me.Id, bookId)).Should().Equal([ReadingState.Reading], "no row is Not started");
        (await BooksOnListOf(me.Id)).Should().Equal([bookId], "opening a book puts it on my reading list (#64)");

        // Set back to To read and taken off the list, then opened again: it goes back on
        await SetStateAsync(client, bookId, ReadingState.NotStarted);
        (await client.DeleteAsync($"api/UserActions/unfavorite/{bookId}", Ct)).StatusCode.Should().Be(HttpStatusCode.OK);
        await SavePlaceAsync(client, bookId, "epubcfi(/6/8!/4/2/1:0)", 0.1);
        (await StatesOf(me.Id, bookId)).Should().Equal([ReadingState.Reading], "set back to Not started, then opened again");
        (await BooksOnListOf(me.Id)).Should().Equal([bookId], "opened again: back on the list");

        // Reading on (the reader saves on every page turn) doesn't add it twice
        await SavePlaceAsync(client, bookId, "epubcfi(/6/10!/4/2/1:0)", 0.2);
        (await BooksOnListOf(me.Id)).Should().Equal(bookId);
    }

    [Fact]
    public async Task SavingMyPlace_KeepsMyState_AndSettingMyState_KeepsMyPlace()
    {
        var (client, me) = await factory.LoginAsAsync();
        var bookId = await AddEbookWithFileAsync();
        await SetStateAsync(client, bookId, ReadingState.Read);

        await SavePlaceAsync(client, bookId, "epubcfi(/6/4!/4/2/1:0)", 0.3);
        (await StatesOf(me.Id, bookId)).Should().Equal(ReadingState.Read);

        await SetStateAsync(client, bookId, ReadingState.NotStarted);
        await PlaceShouldBe(client, bookId, "epubcfi(/6/4!/4/2/1:0)", 0.3);
    }

    [Fact]
    public async Task WithoutLoggingIn_TheStateAndThePlace_Return401()
    {
        var bookId = await AddEbookWithFileAsync();
        using var visitor = factory.CreateClient();

        (await SetStateAsync(visitor, bookId, ReadingState.Reading)).StatusCode.Should().Be(HttpStatusCode.Unauthorized);
        (await visitor.GetAsync(ProgressUrl(bookId), Ct)).StatusCode.Should().Be(HttpStatusCode.Unauthorized);
        (await SavePlaceAsync(visitor, bookId, "epubcfi(/6/4!/4/2/1:0)", 0.3)).StatusCode.Should().Be(HttpStatusCode.Unauthorized);
    }

    // ---- In the lists ----

    // The lists bring my state and how far I've come along, so a list doesn't need one request per
    // book (#179). A book I haven't marked is Not started, and only an e-book with a saved place has
    // a fraction. Someone else's row for the same book isn't shown to me.
    // The reading list also says when I last read or changed each book (#64: the Home page's
    // "Currently reading" and the Reading list's "Recently read"); a book I haven't touched has none.
    [Fact]
    public async Task Lists_ShowMyStateAndHowFarIveCome_NotSomeoneElses()
    {
        var (client, me) = await factory.LoginAsAsync();
        var other = await factory.CreateUserAsync();
        var ebook = await AddEbookWithFileAsync();
        var mine = await factory.AddBookAsync(me.Id, title: "My paperback");
        var untouched = await factory.AddBookAsync(title: "Not started by me");
        var lastRead = new DateTime(2026, 3, 1, 12, 0, 0, DateTimeKind.Utc);
        await factory.AddReadingProgressAsync(ebook, me.Id, ReadingState.Reading, "epubcfi(/6/4!/4/2/1:0)", 0.42, lastRead);
        await factory.AddReadingProgressAsync(ebook, other.Id, ReadingState.Read, "epubcfi(/6/40!/4/2/1:0)", 1, lastRead.AddDays(5));
        await factory.AddReadingProgressAsync(mine, me.Id, ReadingState.NotStarted);
        await factory.AddReadingProgressAsync(untouched, other.Id, ReadingState.Read);
        await factory.AddFavoriteAsync(ebook, me.Id);
        await factory.AddFavoriteAsync(untouched, me.Id);

        var library = await ListAsync(client, "api/Library");
        ShouldShow(library[ebook], ReadingState.Reading, 0.42);
        ShouldShow(library[mine], ReadingState.NotStarted, null);
        ShouldShow(library[untouched], ReadingState.NotStarted, null);

        var myBooks = await ListAsync(client, "api/my/books");
        ShouldShow(myBooks[mine], ReadingState.NotStarted, null);

        var readingList = await ListAsync(client, "api/UserActions/favorites");
        ShouldShow(readingList[ebook], ReadingState.Reading, 0.42);
        readingList[ebook].GetProperty("lastReadAt").GetDateTime().Should().Be(lastRead);
        ShouldShow(readingList[untouched], ReadingState.NotStarted, null);
        readingList[untouched].GetProperty("lastReadAt").ValueKind.Should().Be(JsonValueKind.Null);
    }

    // ---- Helpers ----

    private Task<int> AddEbookWithFileAsync() => factory.AddBookAsync(title: "An e-book", setup: b =>
    {
        b.EpubFileKey = $"{Guid.NewGuid():N}/book.epub";
        b.EpubFileName = "book.epub";
        b.EpubFileSize = 3;
    });

    private static Task<HttpResponseMessage> SetStateAsync(HttpClient client, int bookId, ReadingState state) =>
        client.PutAsJsonAsync(StateUrl(bookId), new { state = (int)state }, Ct);

    private static Task<HttpResponseMessage> SavePlaceAsync(HttpClient client, int bookId, string? cfi, double fraction) =>
        client.PutAsJsonAsync(ProgressUrl(bookId), new { cfi, fraction }, Ct);

    private static async Task PlaceShouldBe(HttpClient client, int bookId, string cfi, double fraction)
    {
        var response = await client.GetAsync(ProgressUrl(bookId), Ct);
        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        var place = await ResultOf(response);
        place.GetProperty("cfi").GetString().Should().Be(cfi);
        place.GetProperty("fraction").GetDouble().Should().BeApproximately(fraction, 0.0001);
    }

    /// <summary>The state in each of the reader's rows for the book (there should be at most one).</summary>
    private Task<List<ReadingState>> StatesOf(string userId, int bookId) => factory.WithDbAsync(db =>
        db.ReadingProgress.Where(p => p.UserId == userId && p.BookId == bookId).Select(p => p.State).ToListAsync(Ct));

    /// <summary>The books on the reader's reading list (#64), one entry each</summary>
    private Task<List<int>> BooksOnListOf(string userId) => factory.WithDbAsync(db =>
        db.ReadingListItems.Where(f => f.UserId == userId).Select(f => f.BookId).ToListAsync(Ct));

    /// <summary>The list's entries by book id. A reading-list entry carries the ids of the book it holds.</summary>
    private static async Task<Dictionary<int, JsonElement>> ListAsync(HttpClient client, string url)
    {
        var response = await client.GetAsync(url, Ct);
        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        return (await ResultOf(response)).EnumerateArray().ToDictionary(e => e.GetProperty("bookId").GetInt32());
    }

    private static void ShouldShow(JsonElement entry, ReadingState state, double? fraction)
    {
        entry.GetProperty("readingState").GetInt32().Should().Be((int)state);

        var shownFraction = entry.GetProperty("readingFraction");
        if (fraction is null)
            shownFraction.ValueKind.Should().Be(JsonValueKind.Null);
        else
            shownFraction.GetDouble().Should().BeApproximately(fraction.Value, 0.0001);
    }
}
