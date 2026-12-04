using AwesomeAssertions;
using Microsoft.EntityFrameworkCore;
using NyriaNest.Api.Tests.TestSupport;
using NyriaNest.Domain.Entities;
using NyriaNest.Domain.Enums;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;

namespace NyriaNest.Api.Tests.Controllers.Loans;

/// <summary>
/// The books I borrow, as the borrower sees them.
/// GET api/UserActions/checkedout, what I have now: only mine, taken from the token, not the URL or
/// body (security finding 1, #48), with whose book it is and a return waiting for confirmation
/// (#85 9a). The self-service borrow went with the shared library's physical books (ADR 0004,
/// removed in #85); friends ask through api/borrow-requests.
/// GET api/UserActions/loan-history (#85 10e), the books I've borrowed from friends and given back.
/// Nothing new is stored: a loan to a friend always starts as an accepted request (a Lent
/// BorrowRequest: who, which book, lent when, with a CheckedOut history row at that moment), and
/// ends with the book's first Returned history row written after it (dated with the confirmed day,
/// which can sort before an earlier return, so "after" goes by the order written, not the date).
/// The loan still out isn't history (it's in checkedout).
/// Both go with the book, so a deleted book leaves the history too (agreed 2026-12-03).
/// </summary>
public class MyLoansTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private const string CheckedOutUrl = "api/UserActions/checkedout";
    private const string Url = "api/UserActions/loan-history";
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    // ---- What I have now ----

    [Fact]
    public async Task CheckedOut_ListsOnlyMyLoans()
    {
        var (client, me) = await factory.LoginAsAsync();
        var other = await factory.CreateUserAsync();
        var myBook = await BookAsync();
        var theirBook = await BookAsync();
        await AddCurrentLoanAsync(myBook, me.Id);
        await AddCurrentLoanAsync(theirBook, other.Id);

        var response = await client.GetAsync(CheckedOutUrl, Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        var body = await response.Content.ReadAsStringAsync(Ct);
        body.Should().Contain($"\"bookId\": {myBook}").And.NotContain($"\"bookId\": {theirBook}");
    }

    [Fact]
    public async Task CheckedOut_shows_the_owner_and_the_reported_return()
    {
        var (client, me) = await factory.LoginAsAsync();
        var anna = await factory.CreateUserAsync();
        var bo = await factory.CreateUserAsync();
        var reported = new DateTime(2026, 11, 20, 0, 0, 0, DateTimeKind.Utc);
        var annasBook = await BookAsync(ownerId: anna.Id);
        var bosBook = await BookAsync(ownerId: bo.Id);
        await AddCurrentLoanAsync(annasBook, me.Id, reportedReturned: reported);
        await AddCurrentLoanAsync(bosBook, me.Id);

        var loans = await MyLoansAsync(client);

        loans[annasBook].GetProperty("ownerUserName").GetString().Should().Be(anna.UserName);
        loans[annasBook].GetProperty("reportedReturnedDate").GetDateTime().Should().Be(reported);
        loans[bosBook].GetProperty("ownerUserName").GetString().Should().Be(bo.UserName);
        loans[bosBook].GetProperty("reportedReturnedDate").ValueKind.Should().Be(JsonValueKind.Null);
    }

    [Fact]
    public async Task CheckedOut_has_no_owner_for_a_shared_library_book()
    {
        var (client, me) = await factory.LoginAsAsync();
        var sharedBook = await BookAsync();
        await AddCurrentLoanAsync(sharedBook, me.Id);

        var loans = await MyLoansAsync(client);

        loans[sharedBook].GetProperty("ownerUserName").ValueKind.Should().Be(JsonValueKind.Null);
    }

    // ---- What I gave back ----

    [Fact]
    public async Task History_without_a_token_is_401()
    {
        var response = await factory.CreateClient().GetAsync(Url, Ct);

        response.StatusCode.Should().Be(HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task A_confirmed_return_is_history_and_the_loan_still_out_is_not()
    {
        // The real path: ask, the owner lends, I report it back, the owner confirms
        var (ownerClient, owner) = await factory.LoginAsAsync();
        var (friendClient, friend) = await factory.LoginAsAsync();
        var returned = await SharedBookAsync(owner, friend, "Given back");
        var stillOut = await SharedBookAsync(owner, friend, "Still out");
        await BorrowAsync(ownerClient, friendClient, returned);
        await BorrowAsync(ownerClient, friendClient, stillOut);
        (await friendClient.PutAsJsonAsync($"api/UserActions/report-returned/{returned}", new { }, Ct)).EnsureSuccessStatusCode();
        var confirmed = await ownerClient.PostAsJsonAsync($"api/my/books/{returned}/return", new { }, Ct);
        confirmed.StatusCode.Should().Be(HttpStatusCode.OK, await confirmed.Content.ReadAsStringAsync(Ct));

        var history = await HistoryAsync(friendClient);

        var loan = history.Should().ContainSingle().Subject;
        loan.GetProperty("bookId").GetInt32().Should().Be(returned);
        loan.GetProperty("bookTitle").GetString().Should().Be("Given back");
        loan.GetProperty("bookAuthor").GetString().Should().Be("Test Author");
        loan.GetProperty("bookType").GetInt32().Should().Be((int)BookTypeEnums.Paperback);
        loan.GetProperty("ownerUserName").GetString().Should().Be(owner.UserName);
        loan.GetProperty("lentOn").GetDateTime().Should().BeCloseTo(DateTime.UtcNow, TimeSpan.FromMinutes(1));
        loan.GetProperty("returnedOn").GetDateTime().Date.Should().Be(DateTime.UtcNow.Date);

        // The owner borrowed nothing
        (await HistoryAsync(ownerClient)).Should().BeEmpty();
    }

    [Fact]
    public async Task History_is_newest_return_first_with_each_loan_of_the_same_book_once()
    {
        var (client, me) = await factory.LoginAsAsync();
        var anna = await factory.CreateUserAsync();
        var bo = await factory.CreateUserAsync();
        var day = DateTime.UtcNow.Date;
        var annas = await BookAsync(anna.Id, "Anna's paperback");
        var bos = await BookAsync(bo.Id, "Bo's hardcover");

        // Anna's book, twice: lent day -30, back day -20; lent again day -10, back day -5
        await LoanAsync(annas, me.Id, lentAt: day.AddDays(-30).AddHours(9), returnedAt: day.AddDays(-20));
        await LoanAsync(annas, me.Id, lentAt: day.AddDays(-10).AddHours(9), returnedAt: day.AddDays(-5));
        // Bo's: lent day -15, back day -12; then lent to someone else, back day -8 (not mine)
        await LoanAsync(bos, me.Id, lentAt: day.AddDays(-15).AddHours(9), returnedAt: day.AddDays(-12));
        await LoanAsync(bos, anna.Id, lentAt: day.AddDays(-11).AddHours(9), returnedAt: day.AddDays(-8));

        var history = await HistoryAsync(client);

        history.Select(l => (l.GetProperty("bookId").GetInt32(), l.GetProperty("returnedOn").GetDateTime().Date))
            .Should().Equal((annas, day.AddDays(-5)), (bos, day.AddDays(-12)), (annas, day.AddDays(-20)));
        history.Select(l => l.GetProperty("lentOn").GetDateTime())
            .Should().Equal(day.AddDays(-10).AddHours(9), day.AddDays(-15).AddHours(9), day.AddDays(-30).AddHours(9));
        history[1].GetProperty("ownerUserName").GetString().Should().Be(bo.UserName);
    }

    [Fact]
    public async Task The_previous_borrowers_return_on_the_day_I_borrowed_it_is_not_mine()
    {
        // Bo gives it back at 10:00 (confirmed that day, so recorded at 10:00); I borrow it at
        // 11:00; the owner confirms my return days later, dated that same day (recorded at
        // midnight, so it sorts before Bo's). Going by the time alone would mix them up:
        // each loan's return is the first one written after its lend.
        var (client, me) = await factory.LoginAsAsync();
        var (boClient, bo) = await factory.LoginAsAsync();
        var anna = await factory.CreateUserAsync();
        var day = DateTime.UtcNow.Date.AddDays(-3);
        var book = await BookAsync(anna.Id, "Busy paperback");

        await LoanAsync(book, bo.Id, lentAt: day.AddDays(-7), returnedAt: day.AddHours(10));
        await LoanAsync(book, me.Id, lentAt: day.AddHours(11), returnedAt: day);

        var mine = (await HistoryAsync(client)).Should().ContainSingle().Subject;
        mine.GetProperty("lentOn").GetDateTime().Should().Be(day.AddHours(11));
        mine.GetProperty("returnedOn").GetDateTime().Should().Be(day);
        var bos = (await HistoryAsync(boClient)).Should().ContainSingle().Subject;
        bos.GetProperty("returnedOn").GetDateTime().Should().Be(day.AddHours(10));
    }

    [Fact]
    public async Task A_lent_request_whose_book_is_still_out_is_not_history_even_with_an_older_return()
    {
        // I borrowed it before and gave it back; now I have it again: one past loan, not two
        var (client, me) = await factory.LoginAsAsync();
        var anna = await factory.CreateUserAsync();
        var day = DateTime.UtcNow.Date;
        var book = await BookAsync(anna.Id, "Again");

        await LoanAsync(book, me.Id, lentAt: day.AddDays(-20), returnedAt: day.AddDays(-15));
        await LoanAsync(book, me.Id, lentAt: day.AddDays(-3), returnedAt: null);

        var history = await HistoryAsync(client);

        history.Should().ContainSingle().Which.GetProperty("returnedOn").GetDateTime().Should().Be(day.AddDays(-15));
    }

    // ---- Helpers ----

    private static async Task<Dictionary<int, JsonElement>> MyLoansAsync(HttpClient client)
    {
        var response = await client.GetAsync(CheckedOutUrl, Ct);
        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync(Ct));
        return doc.RootElement.GetProperty("result").EnumerateArray()
            .ToDictionary(l => l.GetProperty("bookId").GetInt32(), l => l.Clone());
    }

    private static async Task<List<JsonElement>> HistoryAsync(HttpClient client)
    {
        var response = await client.GetAsync(Url, Ct);
        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync(Ct));
        return doc.RootElement.GetProperty("result").EnumerateArray().Select(l => l.Clone()).ToList();
    }

    /// <summary>
    /// What accepting a request and confirming the return leave behind: the Lent request, the
    /// CheckedOut history row at the same moment (as AcceptAsync writes them), and once it's back the
    /// Returned row. Each saved on its own, so the rows are written in the order they'd really be.
    /// <paramref name="returnedAt"/> null = still out.
    /// </summary>
    private Task LoanAsync(int bookId, string borrowerId, DateTime lentAt, DateTime? returnedAt) => factory.WithDbAsync(async db =>
    {
        db.BorrowRequests.Add(new BorrowRequest
        {
            BookId = bookId,
            BorrowerId = borrowerId,
            Status = BorrowRequestStatus.Lent,
            RequestedAt = lentAt.AddDays(-1),
            AvailableAt = lentAt.AddDays(-1),
            AnsweredAt = lentAt,
        });
        db.StatusHistoryItems.Add(new StatusHistoryItem { BookId = bookId, BookStatus = BookStatusEnum.CheckedOut, Timestamp = lentAt, Notes = "Lent to someone" });
        await db.SaveChangesAsync(Ct);
        if (returnedAt is { } back)
        {
            db.StatusHistoryItems.Add(new StatusHistoryItem { BookId = bookId, BookStatus = BookStatusEnum.Returned, Timestamp = back, Notes = "Returned by someone" });
            await db.SaveChangesAsync(Ct);
        }
        return true;
    });

    /// <summary>A book of <paramref name="ownerId"/>'s, or a shared library book when null.</summary>
    private Task<int> BookAsync(string? ownerId = null, string title = "A book") => factory.WithDbAsync(async db =>
    {
        var book = TestData.Book(title);
        book.OwnerId = ownerId;
        db.Books.Add(book);
        await db.SaveChangesAsync(Ct);
        return book.BookId;
    });

    /// <summary>A paperback of <paramref name="owner"/>'s, shared with <paramref name="friend"/> (the friendship made once).</summary>
    private Task<int> SharedBookAsync(User owner, User friend, string title) => factory.WithDbAsync(async db =>
    {
        if (!db.Friendships.Any(f => f.RequesterId == owner.Id && f.AddresseeId == friend.Id))
            db.Friendships.Add(new Friendship
            {
                RequesterId = owner.Id,
                AddresseeId = friend.Id,
                Status = FriendshipStatus.Accepted,
                AcceptedAt = DateTime.UtcNow,
                RequesterSharesPhysicalLibrary = true,
            });
        var book = TestData.Book(title);
        book.OwnerId = owner.Id;
        db.Books.Add(book);
        await db.SaveChangesAsync(Ct);
        return book.BookId;
    });

    private static async Task BorrowAsync(HttpClient owner, HttpClient friend, int bookId)
    {
        var asked = await friend.PostAsJsonAsync("api/borrow-requests", new { bookId }, Ct);
        asked.StatusCode.Should().Be(HttpStatusCode.OK, await asked.Content.ReadAsStringAsync(Ct));
        using var doc = JsonDocument.Parse(await asked.Content.ReadAsStringAsync(Ct));
        var id = doc.RootElement.GetProperty("result").GetProperty("id").GetInt32();
        var accepted = await owner.PutAsync($"api/borrow-requests/{id}/accept", null, Ct);
        accepted.StatusCode.Should().Be(HttpStatusCode.OK, await accepted.Content.ReadAsStringAsync(Ct));
    }

    private Task AddCurrentLoanAsync(int bookId, string userId, DateTime? reportedReturned = null) => factory.WithDbAsync(async db =>
    {
        db.CheckOutItems.Add(new()
        {
            BookId = bookId,
            UserId = userId,
            CheckOutDate = DateTime.UtcNow,
            ReturnDate = DateTime.UtcNow.AddDays(14),
            ReportedReturnedDate = reportedReturned,
        });
        var book = await db.Books.SingleAsync(b => b.BookId == bookId, Ct);
        book.BookStatus = BookStatusEnum.CheckedOut;
        await db.SaveChangesAsync(Ct);
    });
}
