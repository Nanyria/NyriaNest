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

    // ---- History ----

    // One Lost row, written by the owner, saying who had it. lostByFriend: they lost it.
    // returnedFirst is its own test. A note is added at the end. On the shelf both boxes are ignored.
    [Theory]
    [InlineData(null, false, null, "Lost")]
    [InlineData(null, false, "Left it on the train", "Lost: Left it on the train")]
    [InlineData(null, true, null, "Lost")]
    [InlineData("Sam", false, null, "Lost while lent to Sam")]
    [InlineData("Sam", true, null, "Lost by Sam")]
    [InlineData("Sam", true, "Dropped it in the bath", "Lost by Sam: Dropped it in the bath")]
    public async Task MarkLost_WritesALostRow_SayingWhoHadIt(string? lentTo, bool lostByFriend, string? notes,
        string expectedNote)
    {
        var (client, me) = await factory.LoginAsAsync();
        var bookId = lentTo == null ? await AddBookAsync(me.Id) : await AddLentBookAsync(me.Id, borrowerName: lentTo);

        var response = await MarkLostAsync(client, bookId, lostByFriend: lostByFriend, notes: notes);

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        var lost = (await HistoryAsync(client, bookId)).Single(h => h.Status == BookStatusEnum.Lost);
        lost.Notes.Should().Be(expectedNote);
        (await factory.WithDbAsync(db => db.StatusHistoryItems.SingleAsync(
            h => h.BookId == bookId && h.BookStatus == BookStatusEnum.Lost, Ct))).UserId.Should().Be(me.Id);
    }

    [Fact]
    public async Task MarkLost_LostByAFriend_NamesThem()
    {
        var (client, me) = await factory.LoginAsAsync();
        var friend = await factory.CreateUserAsync();
        var bookId = await AddLentBookAsync(me.Id, borrowerId: friend.Id);

        var response = await MarkLostAsync(client, bookId, lostByFriend: true);

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        (await HistoryAsync(client, bookId)).Single(h => h.Status == BookStatusEnum.Lost)
            .Notes.Should().Be($"Lost by {friend.UserName}");
    }

    // It came back, then got lost: the return is recorded as a normal return would be, then "Lost"
    [Fact]
    public async Task MarkLost_ReturnedFirst_WritesAReturnedRow_ThenALostRow()
    {
        var (client, me) = await factory.LoginAsAsync();
        var bookId = await AddLentBookAsync(me.Id, borrowerName: "Sam");

        var response = await MarkLostAsync(client, bookId, returnedFirst: true);

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        (await BookAsync(bookId)).BookStatus.Should().Be(BookStatusEnum.Lost);
        (await LoanOfAsync(bookId)).Should().BeNull();
        var history = await HistoryAsync(client, bookId);
        var returned = history.Single(h => h.Status == BookStatusEnum.Returned);
        var lost = history.Single(h => h.Status == BookStatusEnum.Lost);
        returned.Notes.Should().StartWith("Returned by Sam");
        lost.Notes.Should().Be("Lost");
        lost.Id.Should().BeGreaterThan(returned.Id);
    }

    [Fact]
    public async Task MarkLost_ReturnedFirst_OnTheShelf_IsIgnored()
    {
        var (client, me) = await factory.LoginAsAsync();
        var bookId = await AddBookAsync(me.Id);

        var response = await MarkLostAsync(client, bookId, returnedFirst: true);

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        var history = await HistoryAsync(client, bookId);
        history.Should().NotContain(h => h.Status == BookStatusEnum.Returned);
        history.Single(h => h.Status == BookStatusEnum.Lost).Notes.Should().Be("Lost");
    }

    // Both boxes can't be true: the friend didn't lose a book that had come back
    [Fact]
    public async Task MarkLost_LostByFriendAndReturnedFirst_Returns400_AndChangesNothing()
    {
        var (client, me) = await factory.LoginAsAsync();
        var bookId = await AddLentBookAsync(me.Id, borrowerName: "Sam");

        var response = await MarkLostAsync(client, bookId, lostByFriend: true, returnedFirst: true);

        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await BookAsync(bookId)).BookStatus.Should().Be(BookStatusEnum.CheckedOut);
        (await LoanOfAsync(bookId)).Should().NotBeNull();
        (await HistoryAsync(client, bookId)).Should().NotContain(h => h.Status == BookStatusEnum.Lost);
    }

    // ---- Notifications ----

    // Everyone with a current interaction is told once, the owner excluded, as for a delete (#83),
    // but saying what happened. Favorites go and open requests are cancelled.
    [Fact]
    public async Task MarkLost_TellsWhoFavoritedOrAskedForIt_OnceEach_AndCancelsBoth()
    {
        var (client, me) = await factory.LoginAsAsync();
        var favoriter = await factory.CreateUserAsync();
        var requester = await factory.CreateUserAsync();
        var both = await factory.CreateUserAsync();
        var bystander = await factory.CreateUserAsync();
        var bookId = await AddBookAsync(me.Id);
        await AddFavoriteAsync(bookId, favoriter.Id);
        await AddFavoriteAsync(bookId, both.Id);
        var requestId = await AddRequestAsync(bookId, requester.Id);
        await AddRequestAsync(bookId, both.Id);

        var response = await MarkLostAsync(client, bookId);

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        (await MessagesOf(favoriter.Id)).Should().Equal(
            "\"Gone missing\" was marked as lost by its owner, so it was removed from your reading list.");
        (await MessagesOf(requester.Id)).Should().Equal(
            "\"Gone missing\" was marked as lost by its owner, so your request to borrow it was cancelled.");
        (await MessagesOf(both.Id)).Should().ContainSingle();
        (await MessagesOf(me.Id)).Should().BeEmpty();
        (await MessagesOf(bystander.Id)).Should().BeEmpty();
        (await factory.WithDbAsync(db => db.FavoriteItems.CountAsync(f => f.BookId == bookId, Ct))).Should().Be(0);
        (await factory.WithDbAsync(db => db.BorrowRequests.SingleAsync(r => r.Id == requestId, Ct)))
            .Status.Should().Be(BorrowRequestStatus.Cancelled);
    }

    // The friend who had it is told their loan ended, whether or not they lost it (that's in the history),
    // and a friend waiting for it that their request was cancelled
    [Theory]
    [InlineData(false)]
    [InlineData(true)] // lost by the friend
    public async Task MarkLost_LentToAFriend_TellsThemTheLoanEnded_AndTheQueueIsCancelled(bool lostByFriend)
    {
        var (client, me) = await factory.LoginAsAsync();
        var friend = await factory.CreateUserAsync();
        var waiting = await factory.CreateUserAsync();
        var bookId = await AddLentBookAsync(me.Id, borrowerId: friend.Id);
        await AddReservationAsync(bookId, waiting.Id);

        var response = await MarkLostAsync(client, bookId, lostByFriend: lostByFriend);

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        (await MessagesOf(friend.Id)).Should().Equal(
            "\"Lent out\" was marked as lost by its owner, so your loan was cancelled.");
        (await MessagesOf(waiting.Id)).Should().Equal(
            "\"Lent out\" was marked as lost by its owner, so your request was cancelled.");
        (await factory.WithDbAsync(db => db.ReservationItems.CountAsync(r => r.BookId == bookId, Ct))).Should().Be(0);
    }

    // For the friend it was a normal return: they're thanked as usual, not told it's lost.
    // The queue doesn't open, since the book is lost right after.
    [Fact]
    public async Task MarkLost_ReturnedFirst_ConfirmsTheFriendsReturn_AndTellsTheQueueItsLost()
    {
        var (client, me) = await factory.LoginAsAsync();
        var friend = await factory.CreateUserAsync();
        var waiting = await factory.CreateUserAsync();
        var bookId = await AddLentBookAsync(me.Id, borrowerId: friend.Id);
        await AddReservationAsync(bookId, waiting.Id);

        var response = await MarkLostAsync(client, bookId, returnedFirst: true);

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        (await MessagesOf(friend.Id)).Should().Equal(
            $"{me.UserName} confirmed that \"Lent out\" is back. Thanks for returning it!");
        (await MessagesOf(waiting.Id)).Should().Equal(
            "\"Lent out\" was marked as lost by its owner, so your request was cancelled.");
        (await factory.WithDbAsync(db => db.BorrowRequests.CountAsync(
            r => r.BookId == bookId && r.Status == BorrowRequestStatus.Requested, Ct))).Should().Be(0);
    }

    // Found again tells no one: their favorites and requests were already gone, as for an admin's restore
    [Fact]
    public async Task Found_TellsNoOne()
    {
        var (client, me) = await factory.LoginAsAsync();
        var favoriter = await factory.CreateUserAsync();
        var bookId = await AddBookAsync(me.Id);
        await AddFavoriteAsync(bookId, favoriter.Id);
        (await MarkLostAsync(client, bookId)).StatusCode.Should().Be(HttpStatusCode.OK);

        var response = await client.PostAsync($"api/my/books/{bookId}/found", null, Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        (await MessagesOf(favoriter.Id)).Should().ContainSingle("only the lost message, nothing on found");
        (await MessagesOf(me.Id)).Should().BeEmpty();
    }

    // ---- Found again ----

    [Fact]
    public async Task Found_MyLostBook_MakesItAvailable_AndWritesAFoundRow()
    {
        var (client, me) = await factory.LoginAsAsync();
        var bookId = await AddBookAsync(me.Id);
        (await MarkLostAsync(client, bookId)).StatusCode.Should().Be(HttpStatusCode.OK);

        var response = await client.PostAsync($"api/my/books/{bookId}/found", null, Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        (await BookAsync(bookId)).BookStatus.Should().Be(BookStatusEnum.Available);
        var history = await HistoryAsync(client, bookId);
        var found = history.Single(h => h.Notes == "Found again");
        found.Status.Should().Be(BookStatusEnum.Available);
        found.Id.Should().BeGreaterThan(history.Single(h => h.Status == BookStatusEnum.Lost).Id);
        (await factory.WithDbAsync(db => db.StatusHistoryItems.SingleAsync(
            h => h.StatusHistoryItemId == found.Id, Ct))).UserId.Should().Be(me.Id);
    }

    // The owner can find a book whoever marked it lost: an admin only does that to help
    [Fact]
    public async Task Found_MyBookAnAdminMarkedLost_Works()
    {
        var (client, me) = await factory.LoginAsAsync();
        var bookId = await AddBookAsync(me.Id, adminStatus: BookStatusEnum.Lost);

        var response = await client.PostAsync($"api/my/books/{bookId}/found", null, Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        (await BookAsync(bookId)).BookStatus.Should().Be(BookStatusEnum.Available);
    }

    [Fact]
    public async Task Found_MyBookThatIsntLost_Returns400()
    {
        var (client, me) = await factory.LoginAsAsync();
        var bookId = await AddBookAsync(me.Id);

        var response = await client.PostAsync($"api/my/books/{bookId}/found", null, Ct);

        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await response.Content.ReadAsStringAsync(Ct)).Should().Contain("isn't lost");
        (await BookAsync(bookId)).BookStatus.Should().Be(BookStatusEnum.Available);
    }

    // Only an admin can make a book both lost and removed; Removed is theirs, so it stays as it is
    [Fact]
    public async Task Found_MyLostBookAnAdminRemoved_Returns400_AndChangesNothing()
    {
        var (client, me) = await factory.LoginAsAsync();
        var bookId = await AddBookAsync(me.Id, adminStatus: BookStatusEnum.Lost);
        await factory.WithDbAsync(async db =>
        {
            var book = await db.Books.SingleAsync(b => b.BookId == bookId, Ct);
            TestData.TakeDown(book, BookStatusEnum.Removed);
            await db.SaveChangesAsync(Ct);
        });

        var response = await client.PostAsync($"api/my/books/{bookId}/found", null, Ct);

        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        var book = await BookAsync(bookId);
        book.BookStatus.Should().Be(BookStatusEnum.Lost);
        book.AdminStatus.Should().Be(BookStatusEnum.Removed);
    }

    [Theory]
    [InlineData(true)]  // someone else's book
    [InlineData(false)] // a shared-library book
    public async Task Found_ABookThatIsntMine_Returns404_AndChangesNothing(bool ownedBySomeoneElse)
    {
        var (client, _) = await factory.LoginAsAsync();
        var owner = ownedBySomeoneElse ? (await factory.CreateUserAsync()).Id : null;
        var bookId = await AddBookAsync(owner, adminStatus: BookStatusEnum.Lost);

        var response = await client.PostAsync($"api/my/books/{bookId}/found", null, Ct);

        response.StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await BookAsync(bookId)).BookStatus.Should().Be(BookStatusEnum.Lost);
    }

    // ---- Helpers ----

    private Task<HttpResponseMessage> MarkLostAsync(HttpClient client, int bookId, bool lostByFriend = false,
        bool returnedFirst = false, string? notes = null) =>
        client.PostAsJsonAsync($"api/my/books/{bookId}/lost", new { lostByFriend, returnedFirst, notes }, Ct);

    private record HistoryRow(int Id, BookStatusEnum Status, string? Notes);

    private static async Task<List<HistoryRow>> HistoryAsync(HttpClient client, int bookId)
    {
        var response = await client.GetAsync($"api/my/books/{bookId}/history", Ct);
        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        return (await ResultAsync(response)).EnumerateArray()
            .Select(h => new HistoryRow(
                h.GetProperty("statusHistoryItemId").GetInt32(),
                (BookStatusEnum)h.GetProperty("bookStatus").GetInt32(),
                h.GetProperty("notes").GetString()))
            .ToList();
    }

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

    private Task AddFavoriteAsync(int bookId, string userId) => factory.WithDbAsync(async db =>
    {
        db.FavoriteItems.Add(new() { BookId = bookId, UserId = userId });
        await db.SaveChangesAsync(Ct);
    });

    // A friend waiting for a lent book (#85 10j: a reservation is a friend's request)
    private Task AddReservationAsync(int bookId, string userId) => factory.WithDbAsync(async db =>
    {
        db.ReservationItems.Add(new() { BookId = bookId, UserId = userId, ReservationDate = DateTime.UtcNow.AddDays(-1) });
        await db.SaveChangesAsync(Ct);
    });

    // An open request to borrow a book on the shelf
    private Task<int> AddRequestAsync(int bookId, string userId) => factory.WithDbAsync(async db =>
    {
        var request = new BorrowRequest
        {
            BookId = bookId,
            BorrowerId = userId,
            Status = BorrowRequestStatus.Requested,
            RequestedAt = DateTime.UtcNow.AddDays(-1),
            AvailableAt = DateTime.UtcNow.AddDays(-1),
        };
        db.BorrowRequests.Add(request);
        await db.SaveChangesAsync(Ct);
        return request.Id;
    });

    private Task<List<string>> MessagesOf(string userId) => factory.WithDbAsync(db =>
        db.NotificationItems.Where(n => n.UserId == userId).Select(n => n.Message).ToListAsync(Ct));

    private Task<CheckedOutItem?> LoanOfAsync(int bookId) => factory.WithDbAsync(db =>
        db.CheckOutItems.AsNoTracking().SingleOrDefaultAsync(c => c.BookId == bookId, Ct));
}
