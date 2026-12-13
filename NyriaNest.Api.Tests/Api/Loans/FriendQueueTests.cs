using AwesomeAssertions;
using Microsoft.EntityFrameworkCore;
using NyriaNest.Api.Tests.TestSupport;
using NyriaNest.Domain.Entities;
using NyriaNest.Domain.Enums;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using static NyriaNest.Api.Tests.TestSupport.TestDates;

namespace NyriaNest.Api.Tests.Api.Loans;

/// <summary>
/// #85 step 4: the queue for a friend's book. A friend who is shared with reserves through the
/// same endpoints as before (api/UserActions/reserve and unreserve), but only while the book is
/// lent out; a free book is asked for instead. When the book comes back, everyone in the queue
/// gets an open request that keeps the date they started waiting, and the owner chooses, as for
/// any requests (BorrowRequestServiceTests). Nothing is handed on after a decline: all are open.
/// </summary>
public class FriendQueueTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private static string ReserveUrl(int bookId) => $"api/UserActions/reserve/{bookId}";
    private static string UnreserveUrl(int bookId) => $"api/UserActions/unreserve/{bookId}";
    private static string ReturnUrl(int bookId) => $"api/my/books/{bookId}/return";
    private const string AskUrl = "api/borrow-requests";
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    // ---- Reserving ----

    [Fact]
    public async Task A_friend_can_reserve_a_lent_out_book_and_is_expected_to_get_it_when_the_loan_is_due()
    {
        var (owner, ownerClient) = await OwnerAsync();
        var (friend, friendClient) = await FriendOfAsync(owner);
        var bookId = await BookOfAsync(owner, lentToName: true);

        var response = await friendClient.PutAsync(ReserveUrl(bookId), null, Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        var reservation = await factory.WithDbAsync(db => db.ReservationItems.SingleAsync(r => r.BookId == bookId, Ct));
        reservation.UserId.Should().Be(friend.Id);
        var due = await factory.WithDbAsync(db => db.CheckOutItems.Where(l => l.BookId == bookId).Select(l => l.ReturnDate).SingleAsync(Ct));
        reservation.AvailabilityDate.Should().Be(due);
    }

    [Fact]
    public async Task A_free_book_cant_be_reserved_it_is_asked_for_instead()
    {
        var (owner, _) = await OwnerAsync();
        var (_, friendClient) = await FriendOfAsync(owner);
        var bookId = await BookOfAsync(owner);

        var response = await friendClient.PutAsync(ReserveUrl(bookId), null, Ct);

        response.StatusCode.Should().Be(HttpStatusCode.Conflict);
        (await response.Content.ReadAsStringAsync(Ct)).Should().Contain("ask");
        (await ReservationsOf(bookId)).Should().BeEmpty();
    }

    [Fact]
    public async Task A_friends_ebook_cant_be_asked_for_it_is_read_instead()
    {
        // #87: a friend who shares e-books with me shows them all, to read in the app.
        // An e-book is never lent, so it can't be reserved either (a free book is asked for).
        var (owner, _) = await OwnerAsync();
        var (friendClient, friend) = await factory.LoginAsAsync();
        await factory.BefriendAsync(owner, friend, requesterShares: false, requesterSharesEbooks: true);
        var bookId = await factory.AddBookAsync(owner.Id, type: BookTypeEnums.EBook);

        var asked = await friendClient.PostAsJsonAsync(AskUrl, new { bookId }, Ct);

        asked.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await asked.Content.ReadAsStringAsync(Ct)).Should().Contain("E-books aren't lent");
        (await factory.WithDbAsync(db => db.BorrowRequests.AnyAsync(r => r.BookId == bookId, Ct))).Should().BeFalse();
    }

    [Fact]
    public async Task Someone_the_owner_doesnt_share_with_cant_reserve_it_looks_missing()
    {
        var (owner, _) = await OwnerAsync();
        var (_, notSharedClient) = await FriendOfAsync(owner, ownerShares: false);
        var (strangerClient, _) = await factory.LoginAsAsync();
        var bookId = await BookOfAsync(owner, lentToName: true);

        (await notSharedClient.PutAsync(ReserveUrl(bookId), null, Ct)).StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await strangerClient.PutAsync(ReserveUrl(bookId), null, Ct)).StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await ReservationsOf(bookId)).Should().BeEmpty();
    }

    [Fact]
    public async Task You_cant_reserve_a_book_you_have_already_asked_for()
    {
        // Lent to a name after the friend asked: asking and reserving are one place in line, not two
        var (owner, _) = await OwnerAsync();
        var (friend, friendClient) = await FriendOfAsync(owner);
        var bookId = await BookOfAsync(owner);
        (await friendClient.PostAsJsonAsync(AskUrl, new { bookId }, Ct)).StatusCode.Should().Be(HttpStatusCode.OK);
        await LendToNameAsync(bookId);

        var response = await friendClient.PutAsync(ReserveUrl(bookId), null, Ct);

        response.StatusCode.Should().Be(HttpStatusCode.Conflict);
        (await ReservationsOf(bookId)).Should().BeEmpty();
    }

    // ---- The book comes back: everyone in the queue is asked for, and the owner chooses ----

    [Fact]
    public async Task When_the_book_comes_back_everyone_in_the_queue_gets_a_request_waiting_since_they_reserved()
    {
        var (owner, ownerClient) = await OwnerAsync();
        var (first, firstClient) = await FriendOfAsync(owner);
        var (second, secondClient) = await FriendOfAsync(owner);
        var bookId = await BookOfAsync(owner, lentToName: true);
        (await firstClient.PutAsync(ReserveUrl(bookId), null, Ct)).StatusCode.Should().Be(HttpStatusCode.OK);
        (await secondClient.PutAsync(ReserveUrl(bookId), null, Ct)).StatusCode.Should().Be(HttpStatusCode.OK);
        var reservedAt = (await ReservationsOf(bookId)).ToDictionary(r => r.UserId, r => r.ReservationDate);

        var returned = await ownerClient.PostAsync(ReturnUrl(bookId), null, Ct);

        returned.StatusCode.Should().Be(HttpStatusCode.OK, await returned.Content.ReadAsStringAsync(Ct));
        var requests = await factory.WithDbAsync(db => db.BorrowRequests.Where(r => r.BookId == bookId).ToListAsync(Ct));
        requests.Select(r => r.BorrowerId).Should().BeEquivalentTo([first.Id, second.Id]);
        requests.Should().AllSatisfy(r =>
        {
            r.Status.Should().Be(BorrowRequestStatus.Requested);
            r.RequestedAt.Should().Be(reservedAt[r.BorrowerId], "the owner sees how long each has waited");
            r.AvailableAt.Should().BeCloseTo(DateTime.UtcNow, TimeSpan.FromMinutes(1));
        });

        // The reservations became the requests; the book is free for the owner to lend
        (await ReservationsOf(bookId)).Should().BeEmpty();
        (await factory.WithDbAsync(db => db.Books.Where(b => b.BookId == bookId).Select(b => b.BookStatus).SingleAsync(Ct)))
            .Should().Be(BookStatusEnum.Available);

        // One message to the owner naming everyone waiting, one to each friend
        var ownerTold = await factory.NotificationsOf(owner.Id, bookId);
        ownerTold.Should().ContainSingle(n => n.Type == NotificationType.LoanRequested)
            .Which.Message.Should().Contain(first.UserName).And.Contain(second.UserName);
        // 10j: no "asked to lend it to you": everyone's request is open, the owner chooses
        var title = await factory.WithDbAsync(db => db.Books.Where(b => b.BookId == bookId).Select(b => b.Title).SingleAsync(Ct));
        foreach (var friend in new[] { first, second })
        {
            (await factory.NotificationsOf(friend.Id, bookId)).Should().ContainSingle(n => n.Type == NotificationType.ReservationAvailable)
                .Which.Message.Should().Be($"\"{title}\" is back. Your request is open and {owner.UserName} has been notified.");
        }
    }

    [Fact]
    public async Task After_it_came_back_others_ask_alongside_the_queue_and_cant_reserve()
    {
        var (owner, ownerClient) = await OwnerAsync();
        var (_, firstClient) = await FriendOfAsync(owner);
        var (_, lateClient) = await FriendOfAsync(owner);
        var bookId = await BookOfAsync(owner, lentToName: true);
        await firstClient.PutAsync(ReserveUrl(bookId), null, Ct);
        await ownerClient.PostAsync(ReturnUrl(bookId), null, Ct);

        var reserved = await lateClient.PutAsync(ReserveUrl(bookId), null, Ct);
        var asked = await lateClient.PostAsJsonAsync(AskUrl, new { bookId }, Ct);

        reserved.StatusCode.Should().Be(HttpStatusCode.Conflict);
        asked.StatusCode.Should().Be(HttpStatusCode.OK, await asked.Content.ReadAsStringAsync(Ct));
        (await factory.WithDbAsync(db => db.BorrowRequests.CountAsync(r => r.BookId == bookId && r.Status == BorrowRequestStatus.Requested, Ct)))
            .Should().Be(2);
    }

    [Fact]
    public async Task When_the_book_comes_back_with_no_queue_nobody_is_asked_for()
    {
        var (owner, ownerClient) = await OwnerAsync();
        var bookId = await BookOfAsync(owner, lentToName: true);

        await ownerClient.PostAsync(ReturnUrl(bookId), null, Ct);

        (await factory.WithDbAsync(db => db.BorrowRequests.AnyAsync(r => r.BookId == bookId, Ct))).Should().BeFalse();
        (await factory.WithDbAsync(db => db.Books.Where(b => b.BookId == bookId).Select(b => b.BookStatus).SingleAsync(Ct)))
            .Should().Be(BookStatusEnum.Available);
    }

    // ---- Leaving the queue ----

    [Fact]
    public async Task Leaving_the_queue_while_the_book_is_lent_just_leaves_it()
    {
        var (owner, _) = await OwnerAsync();
        var (_, friendClient) = await FriendOfAsync(owner);
        var bookId = await BookOfAsync(owner, lentToName: true);
        await friendClient.PutAsync(ReserveUrl(bookId), null, Ct);

        var left = await friendClient.PutAsync(UnreserveUrl(bookId), null, Ct);

        left.StatusCode.Should().Be(HttpStatusCode.OK, await left.Content.ReadAsStringAsync(Ct));
        (await ReservationsOf(bookId)).Should().BeEmpty();
        (await factory.WithDbAsync(db => db.BorrowRequests.AnyAsync(r => r.BookId == bookId, Ct))).Should().BeFalse();
    }

    // #155: a friend who asked while the book was free, and was queued when it was lent to someone else
    // (#85 10j), withdraws by leaving the queue. Their request is then finished, as Withdrawn.

    [Fact]
    public async Task Leaving_the_queue_after_being_queued_withdraws_the_request_and_it_shows_in_history()
    {
        var (_, _, _, waiterClient, bookId, requestId) = await QueuedBehindAFriendAsync();

        var left = await waiterClient.PutAsync(UnreserveUrl(bookId), null, Ct);

        left.StatusCode.Should().Be(HttpStatusCode.OK, await left.Content.ReadAsStringAsync(Ct));
        var request = await factory.WithDbAsync(db => db.BorrowRequests.SingleAsync(r => r.Id == requestId, Ct));
        request.Status.Should().Be(BorrowRequestStatus.Withdrawn);
        request.AnsweredAt.Should().BeCloseTo(DateTime.UtcNow, TimeSpan.FromMinutes(1));

        var history = await waiterClient.GetFromJsonAsync<JsonElement>($"{AskUrl}/mine?includeAnswered=true", Ct);
        history.GetProperty("result").EnumerateArray()
            .Where(r => r.GetProperty("id").GetInt32() == requestId)
            .Select(r => r.GetProperty("status").GetInt32())
            .Should().Equal((int)BorrowRequestStatus.Withdrawn);
    }

    [Fact]
    public async Task After_leaving_the_queue_the_friend_isnt_asked_for_when_the_book_comes_back()
    {
        var (_, ownerClient, waiter, waiterClient, bookId, _) = await QueuedBehindAFriendAsync();
        await waiterClient.PutAsync(UnreserveUrl(bookId), null, Ct);

        var returned = await ownerClient.PostAsJsonAsync(ReturnUrl(bookId), new { returnedOn = Today }, Ct);

        returned.StatusCode.Should().Be(HttpStatusCode.OK, await returned.Content.ReadAsStringAsync(Ct));
        (await factory.WithDbAsync(db => db.BorrowRequests.AnyAsync(
            r => r.BookId == bookId && r.BorrowerId == waiter.Id && r.Status == BorrowRequestStatus.Requested, Ct)))
            .Should().BeFalse();
    }

    [Fact]
    public async Task Leaving_a_later_queue_leaves_a_queued_request_from_an_earlier_loan_alone()
    {
        // An earlier loan queued the friend; the book came back and that request was carried on (10j),
        // so the old row stays Queued. Now it's lent again, and the friend reserves and leaves.
        var (owner, _) = await OwnerAsync();
        var (friend, friendClient) = await FriendOfAsync(owner);
        var bookId = await BookOfAsync(owner, lentToName: true);
        var oldId = await factory.WithDbAsync(async db =>
        {
            var old = new BorrowRequest
            {
                BookId = bookId,
                BorrowerId = friend.Id,
                Status = BorrowRequestStatus.Queued,
                RequestedAt = DateTime.UtcNow.AddDays(-60),
            };
            db.BorrowRequests.Add(old);
            await db.SaveChangesAsync(Ct);
            return old.Id;
        });
        (await friendClient.PutAsync(ReserveUrl(bookId), null, Ct)).StatusCode.Should().Be(HttpStatusCode.OK);

        var left = await friendClient.PutAsync(UnreserveUrl(bookId), null, Ct);

        left.StatusCode.Should().Be(HttpStatusCode.OK, await left.Content.ReadAsStringAsync(Ct));
        var old = await factory.WithDbAsync(db => db.BorrowRequests.SingleAsync(r => r.Id == oldId, Ct));
        old.Status.Should().Be(BorrowRequestStatus.Queued);
        old.AnsweredAt.Should().BeNull();
    }

    // #153: leaving the queue wrote a Returned history row while the book was still lent, so the
    // borrower's loan history showed the loan as over.

    [Fact]
    public async Task Leaving_the_queue_of_a_lent_book_doesnt_end_the_borrowers_loan_in_their_history()
    {
        var (owner, ownerClient) = await OwnerAsync();
        var (_, borrowerClient) = await FriendOfAsync(owner);
        var (_, waiterClient) = await FriendOfAsync(owner);
        var bookId = await BookOfAsync(owner);
        var requestId = await AskAsync(borrowerClient, bookId);
        (await ownerClient.PutAsync($"{AskUrl}/{requestId}/accept", null, Ct)).StatusCode.Should().Be(HttpStatusCode.OK);
        (await waiterClient.PutAsync(ReserveUrl(bookId), null, Ct)).StatusCode.Should().Be(HttpStatusCode.OK);

        var left = await waiterClient.PutAsync(UnreserveUrl(bookId), null, Ct);

        left.StatusCode.Should().Be(HttpStatusCode.OK, await left.Content.ReadAsStringAsync(Ct));
        var history = await borrowerClient.GetFromJsonAsync<JsonElement>("api/UserActions/loan-history", Ct);
        history.GetProperty("result").EnumerateArray().Select(l => l.GetProperty("bookId").GetInt32()).Should().NotContain(bookId);
        (await factory.WithDbAsync(db => db.StatusHistoryItems.AnyAsync(h => h.BookId == bookId && h.BookStatus == BookStatusEnum.Returned, Ct)))
            .Should().BeFalse();
    }

    // ---- #153: the owner sees who is waiting ----
    // My books (api/my/books) lists the friends waiting for a lent book, first in the queue first.

    [Fact]
    public async Task The_owner_sees_the_friends_waiting_for_a_lent_book_in_queue_order()
    {
        var (owner, ownerClient) = await OwnerAsync();
        var (first, firstClient) = await FriendOfAsync(owner);
        var (second, secondClient) = await FriendOfAsync(owner);
        var bookId = await BookOfAsync(owner, lentToName: true);
        (await firstClient.PutAsync(ReserveUrl(bookId), null, Ct)).StatusCode.Should().Be(HttpStatusCode.OK);
        (await secondClient.PutAsync(ReserveUrl(bookId), null, Ct)).StatusCode.Should().Be(HttpStatusCode.OK);

        (await WaitingFriendsAsync(ownerClient, bookId)).Should().Equal(first.UserName, second.UserName);
    }

    [Fact]
    public async Task A_friend_queued_when_the_book_was_lent_to_someone_else_shows_as_waiting_in_the_owners_list()
    {
        var (_, ownerClient, waiter, _, bookId, _) = await QueuedBehindAFriendAsync();

        var mine = await ownerClient.GetFromJsonAsync<JsonElement>("api/my/books", Ct);

        var book = mine.GetProperty("result").EnumerateArray().Single(b => b.GetProperty("bookId").GetInt32() == bookId);
        Names(book.GetProperty("waitingFriends")).Should().Equal(waiter.UserName);
    }

    [Fact]
    public async Task A_friend_who_left_the_queue_isnt_shown_as_waiting()
    {
        var (_, ownerClient, _, waiterClient, bookId, _) = await QueuedBehindAFriendAsync();
        await waiterClient.PutAsync(UnreserveUrl(bookId), null, Ct);

        (await WaitingFriendsAsync(ownerClient, bookId)).Should().BeEmpty();
    }

    [Fact]
    public async Task A_book_nobody_waits_for_has_no_one_waiting()
    {
        var (owner, ownerClient) = await OwnerAsync();
        var bookId = await BookOfAsync(owner, lentToName: true);

        (await WaitingFriendsAsync(ownerClient, bookId)).Should().BeEmpty();
    }

    // ---- Helpers ----

    private static async Task<List<string?>> WaitingFriendsAsync(HttpClient ownerClient, int bookId)
    {
        var response = await ownerClient.GetAsync($"api/my/books/{bookId}", Ct);
        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        var book = (await response.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("result");
        return Names(book.GetProperty("waitingFriends"));
    }

    private static List<string?> Names(JsonElement array) => array.EnumerateArray().Select(n => n.GetString()).ToList();

    /// <summary>
    /// The waiter asks for a free book, then a friend asks and the owner lends it to the friend:
    /// the waiter's request is Queued and they hold a reservation (#85 10j).
    /// </summary>
    private async Task<(User Owner, HttpClient OwnerClient, User Waiter, HttpClient WaiterClient, int BookId, int RequestId)> QueuedBehindAFriendAsync()
    {
        var (owner, ownerClient) = await OwnerAsync();
        var (waiter, waiterClient) = await FriendOfAsync(owner);
        var (_, borrowerClient) = await FriendOfAsync(owner);
        var bookId = await BookOfAsync(owner);
        var waiterRequest = await AskAsync(waiterClient, bookId);
        var borrowerRequest = await AskAsync(borrowerClient, bookId);

        var lent = await ownerClient.PutAsync($"{AskUrl}/{borrowerRequest}/accept", null, Ct);

        lent.StatusCode.Should().Be(HttpStatusCode.OK, await lent.Content.ReadAsStringAsync(Ct));
        (await factory.WithDbAsync(db => db.BorrowRequests.Where(r => r.Id == waiterRequest).Select(r => r.Status).SingleAsync(Ct)))
            .Should().Be(BorrowRequestStatus.Queued);
        (await ReservationsOf(bookId)).Should().ContainSingle(r => r.UserId == waiter.Id);
        return (owner, ownerClient, waiter, waiterClient, bookId, waiterRequest);
    }

    private static async Task<int> AskAsync(HttpClient client, int bookId)
    {
        var asked = await client.PostAsJsonAsync(AskUrl, new { bookId }, Ct);
        asked.StatusCode.Should().Be(HttpStatusCode.OK, await asked.Content.ReadAsStringAsync(Ct));
        return (await asked.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("result").GetProperty("id").GetInt32();
    }

    private async Task<(User, HttpClient)> OwnerAsync()
    {
        var (client, user) = await factory.LoginAsAsync();
        return (user, client);
    }

    /// <summary>A logged-in friend of <paramref name="owner"/>, who shares their physical library with them unless told not to.</summary>
    private async Task<(User, HttpClient)> FriendOfAsync(User owner, bool ownerShares = true)
    {
        var (client, friend) = await factory.LoginAsAsync();
        await factory.BefriendAsync(owner, friend, requesterShares: ownerShares);
        return (friend, client);
    }

    private Task<int> BookOfAsync(User owner, bool lentToName = false) => factory.WithDbAsync(async db =>
    {
        var book = TestData.Book("A friend's paperback", status: lentToName ? BookStatusEnum.CheckedOut : BookStatusEnum.Available);
        book.OwnerId = owner.Id;
        db.Books.Add(book);
        await db.SaveChangesAsync(Ct);
        if (lentToName)
            await LendToNameAsync(db, book.BookId);
        return book.BookId;
    });

    private Task LendToNameAsync(int bookId) => factory.WithDbAsync(db => LendToNameAsync(db, bookId));

    private static async Task LendToNameAsync(NyriaNest.Infrastructure.Data.AppDbContext db, int bookId)
    {
        var lentAt = DateTime.UtcNow.AddDays(-3);
        db.CheckOutItems.Add(new CheckedOutItem
        {
            BookId = bookId,
            BorrowerName = "Grandma",
            CheckOutDate = lentAt,
            ReturnDate = lentAt.AddDays(14),
        });
        var book = await db.Books.SingleAsync(b => b.BookId == bookId, Ct);
        book.BookStatus = BookStatusEnum.CheckedOut;
        book.AvailabilityDate = lentAt.AddDays(14);
        await db.SaveChangesAsync(Ct);
    }

    private Task<List<ReservationItem>> ReservationsOf(int bookId) => factory.WithDbAsync(db =>
        db.ReservationItems.Where(r => r.BookId == bookId).OrderBy(r => r.ReservationDate).ToListAsync(Ct));
}
