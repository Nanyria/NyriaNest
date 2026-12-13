using AwesomeAssertions;
using Microsoft.EntityFrameworkCore;
using NyriaNest.Api.Tests.TestSupport;
using NyriaNest.Domain.Enums;
using System.Net;
using System.Net.Http.Json;
using static NyriaNest.Api.Tests.TestSupport.TestDates;

namespace NyriaNest.Api.Tests.Api.Books;

/// <summary>
/// The owner routes (api/my/books/{id}/…) only work on the caller's own books. Someone else's book
/// and a shared-library book look missing (404) on every one of them, and nothing about the book
/// changes. Uploading a cover is in CoverImageTests, which also checks that no file was saved.
/// </summary>
public class NotMyBookTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private enum State { Plain, Lent, Lost }

    // Each route gets a book in the state it works on, so a 404 can only mean "not yours"
    private static readonly Dictionary<string, (State State, Func<HttpClient, int, Task<HttpResponseMessage>> Send)> Routes = new()
    {
        ["get"] = (State.Plain, (c, id) => c.GetAsync($"api/my/books/{id}", Ct)),
        ["history"] = (State.Plain, (c, id) => c.GetAsync($"api/my/books/{id}/history", Ct)),
        ["edit"] = (State.Plain, (c, id) => c.PutAsJsonAsync($"api/my/books/{id}", EditBody, Ct)),
        ["delete"] = (State.Lent, (c, id) => c.SendAsync(new HttpRequestMessage(HttpMethod.Delete, $"api/my/books/{id}")
            { Content = JsonContent.Create(new { confirmLent = true }) }, Ct)),
        ["lend"] = (State.Plain, (c, id) => c.PostAsJsonAsync($"api/my/books/{id}/lend", new { borrowerName = "Ruth" }, Ct)),
        ["return"] = (State.Lent, (c, id) => c.PostAsJsonAsync($"api/my/books/{id}/return", new { }, Ct)),
        ["due date"] = (State.Lent, (c, id) => c.PutAsJsonAsync($"api/my/books/{id}/due-date", new { dueDate = Today.AddDays(10) }, Ct)),
        ["lost"] = (State.Plain, (c, id) => c.PostAsync($"api/my/books/{id}/lost", null, Ct)),
        ["found"] = (State.Lost, (c, id) => c.PostAsync($"api/my/books/{id}/found", null, Ct)),
    };

    public static TheoryData<string, bool> RoutesAndBooks()
    {
        var data = new TheoryData<string, bool>();
        foreach (var route in Routes.Keys)
        {
            data.Add(route, true);  // another user's book
            data.Add(route, false); // a shared-library book
        }
        return data;
    }

    [Theory]
    [MemberData(nameof(RoutesAndBooks))]
    public async Task OwnerRoute_OnABookThatIsntMine_Returns404_AndChangesNothing(string route, bool ownedBySomeoneElse)
    {
        var (client, _) = await factory.LoginAsAsync();
        var owner = ownedBySomeoneElse ? (await factory.CreateUserAsync()).Id : null;
        var (state, send) = Routes[route];
        var bookId = await factory.AddBookAsync(owner, title: "Not mine",
            takenDown: state == State.Lost ? BookStatusEnum.Lost : null);
        if (state == State.Lent)
            await factory.AddLoanAsync(bookId, borrowerName: "Ruth");
        var before = await SnapshotAsync(bookId);

        var response = await send(client, bookId);

        response.StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await SnapshotAsync(bookId)).Should().Be(before);
    }

    // ---- Helpers ----

    /// <summary>What the edit form sends: every field.</summary>
    private static readonly object EditBody = new
    {
        title = "Hijacked",
        author = "Test Author",
        bookDescription = "A description",
        publicationYear = 2020,
        coverImagePath = (string?)null,
        genres = new[] { GenreEnums.Fiction },
        bookType = BookTypeEnums.Paperback,
        language = LanguageEnums.English,
    };

    private sealed record Snapshot(string? Title, BookStatusEnum? Status, int Loans, DateTime? DueDate, int History);

    private async Task<Snapshot> SnapshotAsync(int bookId)
    {
        var book = await factory.WithDbAsync(db => db.Books.AsNoTracking().SingleOrDefaultAsync(b => b.BookId == bookId, Ct));
        var loan = await factory.LoanOrNullOf(bookId);
        return new Snapshot(book?.Title, book?.BookStatus, await factory.LoanCountOf(bookId), loan?.ReturnDate,
            (await factory.HistoryOf(bookId)).Count);
    }
}
