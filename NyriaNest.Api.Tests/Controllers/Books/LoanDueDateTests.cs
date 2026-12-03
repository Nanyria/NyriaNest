using AwesomeAssertions;
using Microsoft.EntityFrameworkCore;
using NyriaNest.Api.Tests.TestSupport;
using NyriaNest.Domain.Constants;
using NyriaNest.Domain.Entities;
using NyriaNest.Domain.Enums;
using System.Net;
using System.Net.Http.Json;

namespace NyriaNest.Api.Tests.Controllers.Books;

/// <summary>
/// #133 step 3: the owner changes the due date of an ongoing loan (PUT api/my/books/{id}/due-date),
/// to a name or to a friend; an admin can too (PUT api/Book/{id}/due-date), with a reason when the
/// book is someone else's, as for lending. The new date can't be before the book was lent (a passed
/// one is fine: the loan is just overdue). One history row records it; a friend who has the book is
/// told, and so is the owner when an admin changed it.
/// </summary>
public class LoanDueDateTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;
    private static DateOnly Today => DateOnly.FromDateTime(DateTime.UtcNow);
    private static DateTime Midnight(DateOnly day) => day.ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc);

    // ---- The owner ----

    [Fact]
    public async Task Owner_ChangesTheDueDate_OfALoanToAName_AndItIsRecorded()
    {
        var (client, me) = await factory.LoginAsAsync();
        var bookId = await AddLentBookAsync(me.Id, borrowerName: "Ruth");
        var dueDate = Today.AddDays(40);

        var response = await ChangeAsync(client, bookId, new { dueDate });

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        (await LoanOf(bookId)).ReturnDate.Should().Be(Midnight(dueDate));
        (await BookAsync(bookId)).AvailabilityDate.Should().Be(Midnight(dueDate));
        var history = await HistoryOf(bookId);
        history.Should().ContainSingle();
        history[0].BookStatus.Should().Be(BookStatusEnum.CheckedOut); // still lent
        history[0].UserId.Should().Be(me.Id);
        history[0].Notes.Should().Contain("Due date").And.Contain(dueDate.ToString("yyyy-MM-dd"));
    }

    [Fact]
    public async Task Owner_ChangesTheDueDate_OfAFriendsLoan_AndTheFriendIsTold()
    {
        var (client, me) = await factory.LoginAsAsync();
        var friend = await factory.CreateUserAsync();
        var bookId = await AddLentBookAsync(me.Id, borrowerId: friend.Id, title: "The Hobbit");
        var dueDate = Today.AddDays(3);

        var response = await ChangeAsync(client, bookId, new { dueDate });

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        var loan = await LoanOf(bookId);
        loan.ReturnDate.Should().Be(Midnight(dueDate));
        loan.DueSoonReminderSentAt.Should().BeNull(); // the daily job reminds again for the new date
        loan.OverdueNoticeSentAt.Should().BeNull();
        var told = await NotificationsOf(friend.Id);
        told.Should().ContainSingle();
        told[0].Type.Should().Be(NotificationType.LoanDueDateChanged);
        told[0].BookId.Should().Be(bookId);
        told[0].Message.Should().Contain("The Hobbit").And.Contain(dueDate.ToString("yyyy-MM-dd")).And.Contain(me.UserName!);
        (await NotificationsOf(me.Id)).Should().BeEmpty();
    }

    [Theory]
    [InlineData(0)]   // the day it was lent
    [InlineData(5)]   // has passed already: the loan is overdue
    public async Task Owner_CanSetADueDate_FromTheLendDateOn(int daysAfterLending)
    {
        var (client, me) = await factory.LoginAsAsync();
        var bookId = await AddLentBookAsync(me.Id, borrowerName: "Ruth", lentDaysAgo: 20);
        var dueDate = Today.AddDays(-20 + daysAfterLending);

        var response = await ChangeAsync(client, bookId, new { dueDate });

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        (await LoanOf(bookId)).ReturnDate.Should().Be(Midnight(dueDate));
    }

    [Theory]
    [InlineData("beforeLent")]
    [InlineData("missing")]
    public async Task Owner_WithoutAValidDate_Gets400_AndTheLoanIsUnchanged(string body)
    {
        var (client, me) = await factory.LoginAsAsync();
        var bookId = await AddLentBookAsync(me.Id, borrowerName: "Ruth", lentDaysAgo: 3);
        var before = (await LoanOf(bookId)).ReturnDate;
        object request = body == "beforeLent" ? new { dueDate = Today.AddDays(-4) } : new { };

        var response = await ChangeAsync(client, bookId, request);

        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await LoanOf(bookId)).ReturnDate.Should().Be(before);
        (await HistoryOf(bookId)).Should().BeEmpty();
    }

    [Fact]
    public async Task Owner_OfABookThatIsntLent_Gets409()
    {
        var (client, me) = await factory.LoginAsAsync();
        var bookId = await AddBookAsync(me.Id);

        var response = await ChangeAsync(client, bookId, new { dueDate = Today.AddDays(10) });

        response.StatusCode.Should().Be(HttpStatusCode.Conflict);
        (await HistoryOf(bookId)).Should().BeEmpty();
    }

    [Fact]
    public async Task SomeoneElsesLentBook_LooksMissing_AndIsUnchanged()
    {
        var (client, _) = await factory.LoginAsAsync();
        var owner = await factory.CreateUserAsync();
        var bookId = await AddLentBookAsync(owner.Id, borrowerName: "Ruth");
        var before = (await LoanOf(bookId)).ReturnDate;

        var response = await ChangeAsync(client, bookId, new { dueDate = Today.AddDays(10) });

        response.StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await LoanOf(bookId)).ReturnDate.Should().Be(before);
    }

    [Fact]
    public async Task WithoutLogin_Is401()
    {
        var response = await ChangeAsync(factory.CreateClient(), 1004, new { dueDate = Today });

        response.StatusCode.Should().Be(HttpStatusCode.Unauthorized);
    }

    // ---- An admin ----

    [Theory]
    [InlineData(null)]
    [InlineData("   ")]
    public async Task Admin_OnSomeoneElsesBook_WithoutAReason_Gets400(string? reason)
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var owner = await factory.CreateUserAsync();
        var bookId = await AddLentBookAsync(owner.Id, borrowerName: "Ruth");
        var before = (await LoanOf(bookId)).ReturnDate;

        var response = await AdminChangeAsync(admin, bookId, new { dueDate = Today.AddDays(10), reason });

        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await LoanOf(bookId)).ReturnDate.Should().Be(before);
        (await NotificationsOf(owner.Id)).Should().BeEmpty();
    }

    [Fact]
    public async Task Admin_OnSomeoneElsesBook_WithAReason_ChangesIt_AndTellsTheOwnerAndTheFriend()
    {
        var (admin, adminUser) = await factory.LoginAsAsync(Roles.Admin);
        var owner = await factory.CreateUserAsync();
        var friend = await factory.CreateUserAsync();
        var bookId = await AddLentBookAsync(owner.Id, borrowerId: friend.Id, title: "The Hobbit");
        var dueDate = Today.AddDays(12);

        var response = await AdminChangeAsync(admin, bookId, new { dueDate, reason = "Asked by the owner on the phone" });

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        (await LoanOf(bookId)).ReturnDate.Should().Be(Midnight(dueDate));
        var history = (await HistoryOf(bookId)).Single();
        history.UserId.Should().Be(adminUser.Id);
        history.Notes.Should().Contain("Asked by the owner on the phone");

        var ownerTold = (await NotificationsOf(owner.Id)).Single();
        ownerTold.Type.Should().Be(NotificationType.BookLoanChangedByAdmin);
        ownerTold.Message.Should().Contain("The Hobbit").And.Contain(dueDate.ToString("yyyy-MM-dd"))
            .And.Contain("Asked by the owner on the phone");
        var friendTold = (await NotificationsOf(friend.Id)).Single();
        friendTold.Type.Should().Be(NotificationType.LoanDueDateChanged);
        friendTold.Message.Should().Contain("The Hobbit").And.Contain(dueDate.ToString("yyyy-MM-dd"));
    }

    [Fact]
    public async Task Admin_OnTheirOwnBook_NeedsNoReason_AndTellsNoOwner()
    {
        var (admin, adminUser) = await factory.LoginAsAsync(Roles.Admin);
        var bookId = await AddLentBookAsync(adminUser.Id, borrowerName: "Ruth");

        var response = await AdminChangeAsync(admin, bookId, new { dueDate = Today.AddDays(10) });

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        (await NotificationsOf(adminUser.Id)).Should().BeEmpty();
    }

    [Fact]
    public async Task Admin_Route_AsAUser_Is403()
    {
        var (client, me) = await factory.LoginAsAsync();
        var bookId = await AddLentBookAsync(me.Id, borrowerName: "Ruth");

        var response = await AdminChangeAsync(client, bookId, new { dueDate = Today.AddDays(10), reason = "Mine" });

        response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
    }

    // ---- Helpers ----

    private Task<HttpResponseMessage> ChangeAsync(HttpClient client, int bookId, object body) =>
        client.PutAsJsonAsync($"api/my/books/{bookId}/due-date", body, Ct);

    private Task<HttpResponseMessage> AdminChangeAsync(HttpClient client, int bookId, object body) =>
        client.PutAsJsonAsync($"api/Book/{bookId}/due-date", body, Ct);

    private Task<int> AddBookAsync(string ownerId, string title = "Lendable", BookStatusEnum status = BookStatusEnum.Available) =>
        factory.WithDbAsync(async db =>
        {
            var book = TestData.Book(title, status: status);
            book.OwnerId = ownerId;
            db.Books.Add(book);
            await db.SaveChangesAsync(Ct);
            return book.BookId;
        });

    // Lent at midnight lentDaysAgo days ago, due a month later
    private async Task<int> AddLentBookAsync(string ownerId, string? borrowerName = null, string? borrowerId = null,
        string title = "Lendable", int lentDaysAgo = 0)
    {
        var bookId = await AddBookAsync(ownerId, title, BookStatusEnum.CheckedOut);
        await factory.WithDbAsync(async db =>
        {
            var lentAt = Midnight(Today.AddDays(-lentDaysAgo));
            db.CheckOutItems.Add(new CheckedOutItem
            {
                BookId = bookId,
                BorrowerName = borrowerName,
                UserId = borrowerId,
                CheckOutDate = lentAt,
                ReturnDate = lentAt.AddMonths(1),
                // As if both reminders went out for the old date; a new date starts them over
                DueSoonReminderSentAt = DateTime.UtcNow,
                OverdueNoticeSentAt = DateTime.UtcNow,
            });
            await db.SaveChangesAsync(Ct);
        });
        return bookId;
    }

    private Task<Book> BookAsync(int bookId) => factory.WithDbAsync(db =>
        db.Books.AsNoTracking().SingleAsync(b => b.BookId == bookId, Ct));

    private Task<CheckedOutItem> LoanOf(int bookId) => factory.WithDbAsync(db =>
        db.CheckOutItems.AsNoTracking().SingleAsync(l => l.BookId == bookId, Ct));

    private Task<List<StatusHistoryItem>> HistoryOf(int bookId) => factory.WithDbAsync(db =>
        db.StatusHistoryItems.AsNoTracking().Where(h => h.BookId == bookId).ToListAsync(Ct));

    private Task<List<NotificationItem>> NotificationsOf(string userId) => factory.WithDbAsync(db =>
        db.NotificationItems.AsNoTracking().Where(n => n.UserId == userId).ToListAsync(Ct));
}
