using AwesomeAssertions;
using Microsoft.EntityFrameworkCore;
using NyriaNest.Api.Tests.TestSupport;
using NyriaNest.Domain.Entities;
using NyriaNest.Domain.Enums;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;

namespace NyriaNest.Api.Tests.Controllers.Books;

/// <summary>
/// #134: an owner marks their own book as lost (and later as found again) on api/my/books.
/// Lost is the book's own BookStatus, not an admin status. The note is optional, so it's one click.
/// Someone else's book, or a shared-library one, looks missing (404), as for the other owner endpoints.
/// </summary>
public class OwnerLostTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    // ---- Mark as lost ----

    [Fact]
    public async Task MarkLost_MyBookOnTheShelf_WithoutABody_MakesItLost_AndKeepsItInMyList()
    {
        var (client, me) = await factory.LoginAsAsync();
        var bookId = await AddBookAsync(me.Id);

        var response = await client.PostAsync($"api/my/books/{bookId}/lost", null, Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        (await BookAsync(bookId)).BookStatus.Should().Be(BookStatusEnum.Lost);
        var mine = await client.GetAsync("api/my/books", Ct);
        var listed = (await ResultAsync(mine)).EnumerateArray()
            .Single(b => b.GetProperty("bookId").GetInt32() == bookId);
        listed.GetProperty("bookStatus").GetInt32().Should().Be((int)BookStatusEnum.Lost);
    }

    [Fact]
    public async Task MarkLost_WithANote_Works()
    {
        var (client, me) = await factory.LoginAsAsync();
        var bookId = await AddBookAsync(me.Id);

        var response = await client.PostAsJsonAsync($"api/my/books/{bookId}/lost",
            new { notes = "Left it on the train" }, Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        (await BookAsync(bookId)).BookStatus.Should().Be(BookStatusEnum.Lost);
    }

    [Theory]
    [InlineData(true)]  // someone else's book
    [InlineData(false)] // a shared-library book
    public async Task MarkLost_ABookThatIsntMine_Returns404_AndChangesNothing(bool ownedBySomeoneElse)
    {
        var (client, _) = await factory.LoginAsAsync();
        var owner = ownedBySomeoneElse ? (await factory.CreateUserAsync()).Id : null;
        var bookId = await AddBookAsync(owner);

        var response = await client.PostAsync($"api/my/books/{bookId}/lost", null, Ct);

        response.StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await BookAsync(bookId)).BookStatus.Should().Be(BookStatusEnum.Available);
    }

    [Fact]
    public async Task MarkLost_ABookThatDoesntExist_Returns404()
    {
        var (client, _) = await factory.LoginAsAsync();

        var response = await client.PostAsync("api/my/books/999999/lost", null, Ct);

        response.StatusCode.Should().Be(HttpStatusCode.NotFound);
    }

    [Fact]
    public async Task MarkLost_MyBookAnAdminRemoved_Returns400_AndChangesNothing()
    {
        var (client, me) = await factory.LoginAsAsync();
        var bookId = await AddBookAsync(me.Id, adminStatus: BookStatusEnum.Removed);

        var response = await client.PostAsync($"api/my/books/{bookId}/lost", null, Ct);

        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        var book = await BookAsync(bookId);
        book.BookStatus.Should().Be(BookStatusEnum.Available);
        book.AdminStatus.Should().Be(BookStatusEnum.Removed);
    }

    // ---- A lent book ----

    // A lent book can get lost too, and that doesn't make it returned: the loan ends, whoever has it.
    // Also when the friend has reported it returned: the owner says it's lost, so it's lost.
    // (Who lost it, and the friend being told, come with the history and notification tests.)
    [Theory]
    [InlineData(false)]
    [InlineData(true)] // the friend says it's back
    public async Task MarkLost_MyBookLentToAFriend_EndsTheLoan_AndMakesItLost(bool reportedReturned)
    {
        var (client, me) = await factory.LoginAsAsync();
        var friend = await factory.CreateUserAsync();
        var bookId = await AddLentBookAsync(me.Id, borrowerId: friend.Id,
            reportedReturned: reportedReturned ? DateTime.UtcNow : null);

        var response = await client.PostAsync($"api/my/books/{bookId}/lost", null, Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        (await BookAsync(bookId)).BookStatus.Should().Be(BookStatusEnum.Lost);
        (await LoanOfAsync(bookId)).Should().BeNull();
    }

    [Fact]
    public async Task MarkLost_MyBookLentToAName_EndsTheLoan_AndMakesItLost()
    {
        var (client, me) = await factory.LoginAsAsync();
        var bookId = await AddLentBookAsync(me.Id, borrowerName: "Sam");

        var response = await client.PostAsync($"api/my/books/{bookId}/lost", null, Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        (await BookAsync(bookId)).BookStatus.Should().Be(BookStatusEnum.Lost);
        (await LoanOfAsync(bookId)).Should().BeNull();
    }

    // ---- Helpers ----

    private static async Task<JsonElement> ResultAsync(HttpResponseMessage response)
    {
        using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync(Ct));
        return doc.RootElement.GetProperty("result").Clone();
    }

    private Task<int> AddBookAsync(string? ownerId, BookStatusEnum? adminStatus = null) =>
        factory.WithDbAsync(async db =>
        {
            var book = TestData.Book("Gone missing");
            book.OwnerId = ownerId;
            TestData.TakeDown(book, adminStatus);
            db.Books.Add(book);
            await db.SaveChangesAsync(Ct);
            return book.BookId;
        });

    // Lent to a name, or to a friend (borrowerId), who may have reported it returned
    private Task<int> AddLentBookAsync(string ownerId, string? borrowerName = null, string? borrowerId = null,
        DateTime? reportedReturned = null) => factory.WithDbAsync(async db =>
    {
        var book = TestData.Book("Lent out", status: BookStatusEnum.CheckedOut);
        book.OwnerId = ownerId;
        db.Books.Add(book);
        await db.SaveChangesAsync(Ct);
        db.CheckOutItems.Add(new CheckedOutItem
        {
            BookId = book.BookId,
            UserId = borrowerId,
            BorrowerName = borrowerId == null ? borrowerName ?? "Someone" : null,
            ReportedReturnedDate = reportedReturned,
            CheckOutDate = DateTime.UtcNow,
            ReturnDate = DateTime.UtcNow.AddMonths(1),
        });
        await db.SaveChangesAsync(Ct);
        return book.BookId;
    });

    private Task<Book> BookAsync(int bookId) => factory.WithDbAsync(db =>
        db.Books.AsNoTracking().SingleAsync(b => b.BookId == bookId, Ct));

    private Task<CheckedOutItem?> LoanOfAsync(int bookId) => factory.WithDbAsync(db =>
        db.CheckOutItems.AsNoTracking().SingleOrDefaultAsync(c => c.BookId == bookId, Ct));
}
