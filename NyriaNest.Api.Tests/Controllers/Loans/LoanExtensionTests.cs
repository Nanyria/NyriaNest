using AwesomeAssertions;
using Microsoft.EntityFrameworkCore;
using NyriaNest.Api.Tests.TestSupport;
using NyriaNest.Domain.Constants;
using NyriaNest.Domain.Entities;
using NyriaNest.Domain.Enums;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;

namespace NyriaNest.Api.Tests.Controllers.Loans;

/// <summary>
/// #149: a friend who has borrowed a book asks to extend the loan
/// (PUT api/UserActions/request-extension/{bookId}), with a date after the current due date. One
/// open request per loan; asking again replaces the date. The owner approves (and may pick another
/// date) or declines (PUT api/my/books/{id}/extension/approve|decline); an admin can too, with a
/// reason when the book is someone else's (PUT api/Book/{id}/extension/approve|decline). Approving
/// changes the due date as #133 does. The request lives on the loan, so it ends with the loan.
/// </summary>
public class LoanExtensionTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;
    private static DateOnly Today => DateOnly.FromDateTime(DateTime.UtcNow);
    private static DateTime Midnight(DateOnly day) => day.ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc);
    private static string Iso(DateOnly day) => day.ToString("yyyy-MM-dd");

    // Every lent book in these tests is due in 10 days
    private static DateOnly DueDate => Today.AddDays(10);

    // ---- The friend asks ----

    [Fact]
    public async Task Friend_AsksToExtend_AndTheOwnerIsTold_AndBothSeeTheRequest()
    {
        var (owner, ownerUser) = await factory.LoginAsAsync();
        var (friend, friendUser) = await factory.LoginAsAsync();
        var bookId = await AddLentBookAsync(ownerUser.Id, friendUser.Id, title: "The Hobbit");
        var wanted = Today.AddDays(24);

        var response = await AskAsync(friend, bookId, new { dueDate = wanted });

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        (await FriendSeesRequestedAsync(friend, bookId)).Should().Be(wanted);
        (await OwnerSeesRequestedAsync(owner, bookId)).Should().Be(wanted);
        (await LoanOf(bookId)).ReturnDate.Should().Be(Midnight(DueDate)); // nothing changes until the owner answers
        (await HistoryOf(bookId)).Should().BeEmpty();

        var told = (await NotificationsOf(ownerUser.Id)).Single();
        told.Type.Should().Be(NotificationType.LoanExtensionRequested);
        told.BookId.Should().Be(bookId);
        told.Message.Should().Contain(friendUser.UserName!).And.Contain("The Hobbit").And.Contain(Iso(wanted));
    }

    [Fact]
    public async Task Friend_AsksAgain_AndTheNewDateReplacesTheOld()
    {
        var (owner, ownerUser) = await factory.LoginAsAsync();
        var (friend, friendUser) = await factory.LoginAsAsync();
        var bookId = await AddLentBookAsync(ownerUser.Id, friendUser.Id);
        await AskAsync(friend, bookId, new { dueDate = Today.AddDays(20) });

        var response = await AskAsync(friend, bookId, new { dueDate = Today.AddDays(30) });

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        (await OwnerSeesRequestedAsync(owner, bookId)).Should().Be(Today.AddDays(30));
        (await NotificationsOf(ownerUser.Id)).Should().HaveCount(2); // told again with the new date
    }

    [Theory]
    [InlineData("sameAsDue")]
    [InlineData("beforeDue")]
    [InlineData("missing")]
    public async Task Friend_WithoutADateAfterTheDueDate_Gets400_AndNothingIsAsked(string body)
    {
        var (owner, ownerUser) = await factory.LoginAsAsync();
        var (friend, friendUser) = await factory.LoginAsAsync();
        var bookId = await AddLentBookAsync(ownerUser.Id, friendUser.Id);
        object request = body switch
        {
            "sameAsDue" => new { dueDate = DueDate },
            "beforeDue" => new { dueDate = DueDate.AddDays(-1) },
            _ => new { },
        };

        var response = await AskAsync(friend, bookId, request);

        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await OwnerSeesRequestedAsync(owner, bookId)).Should().BeNull();
        (await NotificationsOf(ownerUser.Id)).Should().BeEmpty();
    }

    [Theory]
    [InlineData("someoneElse")]  // a user who doesn't have the book
    [InlineData("theOwner")]     // the owner can't ask on their own book
    [InlineData("lentToAName")]  // a loan to a name has no borrower who can ask
    [InlineData("notLent")]
    public async Task OnlyTheBorrower_OfACurrentLoan_CanAsk(string who)
    {
        var (owner, ownerUser) = await factory.LoginAsAsync();
        var (other, _) = await factory.LoginAsAsync();
        var friend = await factory.CreateUserAsync();
        var bookId = who switch
        {
            "lentToAName" => await AddLentBookAsync(ownerUser.Id, borrowerName: "Ruth"),
            "notLent" => await AddBookAsync(ownerUser.Id),
            _ => await AddLentBookAsync(ownerUser.Id, friend.Id),
        };

        var response = await AskAsync(who == "theOwner" ? owner : other, bookId, new { dueDate = Today.AddDays(30) });

        response.StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await NotificationsOf(ownerUser.Id)).Should().BeEmpty();
    }

    [Fact]
    public async Task Asking_WithoutLogin_Is401()
    {
        var response = await AskAsync(factory.CreateClient(), 1004, new { dueDate = Today.AddDays(30) });

        response.StatusCode.Should().Be(HttpStatusCode.Unauthorized);
    }

    // ---- The owner answers ----

    [Fact]
    public async Task Owner_Approves_AndTheDueDateBecomesTheRequestedOne_AndTheFriendIsTold()
    {
        var (owner, ownerUser) = await factory.LoginAsAsync();
        var (friend, friendUser) = await factory.LoginAsAsync();
        var bookId = await AddLentBookAsync(ownerUser.Id, friendUser.Id, title: "The Hobbit");
        var wanted = Today.AddDays(24);
        await AskAsync(friend, bookId, new { dueDate = wanted });

        var response = await ApproveAsync(owner, bookId, new { });

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        var loan = await LoanOf(bookId);
        loan.ReturnDate.Should().Be(Midnight(wanted));
        loan.DueSoonReminderSentAt.Should().BeNull(); // #133's reminders start over for the new date
        loan.OverdueNoticeSentAt.Should().BeNull();
        (await BookAsync(bookId)).AvailabilityDate.Should().Be(Midnight(wanted));
        (await OwnerSeesRequestedAsync(owner, bookId)).Should().BeNull(); // answered: no longer open
        var history = (await HistoryOf(bookId)).Single();
        history.UserId.Should().Be(ownerUser.Id);
        history.Notes.Should().Contain(Iso(wanted));

        var told = (await NotificationsOf(friendUser.Id)).Single(); // only the answer, not also "due date changed"
        told.Type.Should().Be(NotificationType.LoanExtensionAnswered);
        told.BookId.Should().Be(bookId);
        told.Message.Should().Contain(ownerUser.UserName!).And.Contain("The Hobbit").And.Contain(Iso(wanted));
    }

    [Fact]
    public async Task Owner_Approves_WithADateOfTheirOwn()
    {
        var (owner, ownerUser) = await factory.LoginAsAsync();
        var (friend, friendUser) = await factory.LoginAsAsync();
        var bookId = await AddLentBookAsync(ownerUser.Id, friendUser.Id);
        await AskAsync(friend, bookId, new { dueDate = Today.AddDays(30) });
        var given = Today.AddDays(17);

        var response = await ApproveAsync(owner, bookId, new { dueDate = given });

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        (await LoanOf(bookId)).ReturnDate.Should().Be(Midnight(given));
        (await NotificationsOf(friendUser.Id)).Single().Message.Should().Contain(Iso(given));
    }

    [Fact]
    public async Task Owner_Declines_AndTheDueDateStays_AndTheFriendIsTold()
    {
        var (owner, ownerUser) = await factory.LoginAsAsync();
        var (friend, friendUser) = await factory.LoginAsAsync();
        var bookId = await AddLentBookAsync(ownerUser.Id, friendUser.Id, title: "The Hobbit");
        await AskAsync(friend, bookId, new { dueDate = Today.AddDays(24) });

        var response = await DeclineAsync(owner, bookId, new { });

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        (await LoanOf(bookId)).ReturnDate.Should().Be(Midnight(DueDate));
        (await FriendSeesRequestedAsync(friend, bookId)).Should().BeNull();
        (await HistoryOf(bookId)).Should().BeEmpty();

        var told = (await NotificationsOf(friendUser.Id)).Single();
        told.Type.Should().Be(NotificationType.LoanExtensionAnswered);
        told.Message.Should().Contain(ownerUser.UserName!).And.Contain("The Hobbit").And.Contain(Iso(DueDate));
    }

    [Theory]
    [InlineData("approve")]
    [InlineData("decline")]
    public async Task Owner_WithNoOpenRequest_Gets409_AndNothingChanges(string answer)
    {
        var (owner, ownerUser) = await factory.LoginAsAsync();
        var friend = await factory.CreateUserAsync();
        var bookId = await AddLentBookAsync(ownerUser.Id, friend.Id);

        var response = answer == "approve"
            ? await ApproveAsync(owner, bookId, new { })
            : await DeclineAsync(owner, bookId, new { });

        response.StatusCode.Should().Be(HttpStatusCode.Conflict);
        (await LoanOf(bookId)).ReturnDate.Should().Be(Midnight(DueDate));
        (await NotificationsOf(friend.Id)).Should().BeEmpty();
    }

    [Theory]
    [InlineData("approve")]
    [InlineData("decline")]
    public async Task OnlyTheOwner_CanAnswer_SomeoneElsesBookLooksMissing(string answer)
    {
        var (_, ownerUser) = await factory.LoginAsAsync();
        var (friend, friendUser) = await factory.LoginAsAsync();
        var bookId = await AddLentBookAsync(ownerUser.Id, friendUser.Id);
        await AskAsync(friend, bookId, new { dueDate = Today.AddDays(24) });

        // The friend tries to approve their own request
        var response = answer == "approve"
            ? await ApproveAsync(friend, bookId, new { })
            : await DeclineAsync(friend, bookId, new { });

        response.StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await LoanOf(bookId)).ReturnDate.Should().Be(Midnight(DueDate));
        (await FriendSeesRequestedAsync(friend, bookId)).Should().Be(Today.AddDays(24));
    }

    // ---- An admin answers ----

    [Fact]
    public async Task Admin_OnSomeoneElsesBook_WithoutAReason_Gets400()
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var (_, ownerUser) = await factory.LoginAsAsync();
        var (friend, friendUser) = await factory.LoginAsAsync();
        var bookId = await AddLentBookAsync(ownerUser.Id, friendUser.Id);
        await AskAsync(friend, bookId, new { dueDate = Today.AddDays(24) });

        var response = await AdminApproveAsync(admin, bookId, new { });

        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await LoanOf(bookId)).ReturnDate.Should().Be(Midnight(DueDate));
        (await FriendSeesRequestedAsync(friend, bookId)).Should().Be(Today.AddDays(24));
    }

    [Fact]
    public async Task Admin_Approves_WithAReason_AndTheFriendIsTold()
    {
        var (admin, adminUser) = await factory.LoginAsAsync(Roles.Admin);
        var (_, ownerUser) = await factory.LoginAsAsync();
        var (friend, friendUser) = await factory.LoginAsAsync();
        var bookId = await AddLentBookAsync(ownerUser.Id, friendUser.Id);
        var wanted = Today.AddDays(24);
        await AskAsync(friend, bookId, new { dueDate = wanted });

        var response = await AdminApproveAsync(admin, bookId, new { reason = "The owner asked on the phone" });

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        (await LoanOf(bookId)).ReturnDate.Should().Be(Midnight(wanted));
        var history = (await HistoryOf(bookId)).Single();
        history.UserId.Should().Be(adminUser.Id);
        history.Notes.Should().Contain("The owner asked on the phone");
        (await NotificationsOf(friendUser.Id)).Should().ContainSingle(n => n.Type == NotificationType.LoanExtensionAnswered);
    }

    [Fact]
    public async Task Admin_Declines_WithAReason_AndTheDueDateStays()
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var (_, ownerUser) = await factory.LoginAsAsync();
        var (friend, friendUser) = await factory.LoginAsAsync();
        var bookId = await AddLentBookAsync(ownerUser.Id, friendUser.Id);
        await AskAsync(friend, bookId, new { dueDate = Today.AddDays(24) });

        var response = await AdminDeclineAsync(admin, bookId, new { reason = "The owner asked on the phone" });

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        (await LoanOf(bookId)).ReturnDate.Should().Be(Midnight(DueDate));
        (await FriendSeesRequestedAsync(friend, bookId)).Should().BeNull();
        (await NotificationsOf(friendUser.Id)).Should().ContainSingle(n => n.Type == NotificationType.LoanExtensionAnswered);
    }

    [Fact]
    public async Task Admin_Route_AsAUser_Is403()
    {
        var (owner, ownerUser) = await factory.LoginAsAsync();
        var (friend, friendUser) = await factory.LoginAsAsync();
        var bookId = await AddLentBookAsync(ownerUser.Id, friendUser.Id);
        await AskAsync(friend, bookId, new { dueDate = Today.AddDays(24) });

        var response = await AdminApproveAsync(owner, bookId, new { reason = "Mine" });

        response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
    }

    // ---- The request ends with the loan ----

    [Fact]
    public async Task ReturningTheBook_ClosesAnOpenRequest()
    {
        var (owner, ownerUser) = await factory.LoginAsAsync();
        var (friend, friendUser) = await factory.LoginAsAsync();
        var bookId = await AddLentBookAsync(ownerUser.Id, friendUser.Id);
        await AskAsync(friend, bookId, new { dueDate = Today.AddDays(24) });

        var returned = await owner.PostAsJsonAsync($"api/my/books/{bookId}/return", new { }, Ct);
        returned.StatusCode.Should().Be(HttpStatusCode.OK, await returned.Content.ReadAsStringAsync(Ct));

        (await OwnerSeesRequestedAsync(owner, bookId)).Should().BeNull();
        (await ApproveAsync(owner, bookId, new { })).StatusCode.Should().Be(HttpStatusCode.Conflict);
    }

    // ---- Helpers ----

    private Task<HttpResponseMessage> AskAsync(HttpClient client, int bookId, object body) =>
        client.PutAsJsonAsync($"api/UserActions/request-extension/{bookId}", body, Ct);

    private Task<HttpResponseMessage> ApproveAsync(HttpClient client, int bookId, object body) =>
        client.PutAsJsonAsync($"api/my/books/{bookId}/extension/approve", body, Ct);

    private Task<HttpResponseMessage> DeclineAsync(HttpClient client, int bookId, object body) =>
        client.PutAsJsonAsync($"api/my/books/{bookId}/extension/decline", body, Ct);

    private Task<HttpResponseMessage> AdminApproveAsync(HttpClient client, int bookId, object body) =>
        client.PutAsJsonAsync($"api/Book/{bookId}/extension/approve", body, Ct);

    private Task<HttpResponseMessage> AdminDeclineAsync(HttpClient client, int bookId, object body) =>
        client.PutAsJsonAsync($"api/Book/{bookId}/extension/decline", body, Ct);

    // The requested date as the friend sees it on My loans (null: no open request)
    private async Task<DateOnly?> FriendSeesRequestedAsync(HttpClient friend, int bookId)
    {
        var response = await friend.GetAsync("api/UserActions/checkedout", Ct);
        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        var loans = (await response.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("result");
        var loan = loans.EnumerateArray().Single(l => l.GetProperty("bookId").GetInt32() == bookId);
        return RequestedDueDateIn(loan);
    }

    // The requested date as the owner sees it on Owned books (null: no open request)
    private async Task<DateOnly?> OwnerSeesRequestedAsync(HttpClient owner, int bookId)
    {
        var response = await owner.GetAsync($"api/my/books/{bookId}", Ct);
        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        return RequestedDueDateIn((await response.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("result"));
    }

    private static DateOnly? RequestedDueDateIn(JsonElement loan)
    {
        loan.TryGetProperty("requestedDueDate", out var value).Should().BeTrue("the DTO carries the requested date");
        return value.ValueKind == JsonValueKind.Null ? null : DateOnly.Parse(value.GetString()![..10]);
    }

    private Task<int> AddBookAsync(string ownerId, string title = "Lendable", BookStatusEnum status = BookStatusEnum.Available) =>
        factory.WithDbAsync(async db =>
        {
            var book = TestData.Book(title, status: status);
            book.OwnerId = ownerId;
            db.Books.Add(book);
            await db.SaveChangesAsync(Ct);
            return book.BookId;
        });

    // Lent 20 days ago, due in 10 days; as if both reminders went out for that date
    private async Task<int> AddLentBookAsync(string ownerId, string? borrowerId = null, string? borrowerName = null,
        string title = "Lendable")
    {
        var bookId = await AddBookAsync(ownerId, title, BookStatusEnum.CheckedOut);
        await factory.WithDbAsync(async db =>
        {
            db.CheckOutItems.Add(new CheckedOutItem
            {
                BookId = bookId,
                UserId = borrowerId,
                BorrowerName = borrowerName,
                CheckOutDate = Midnight(Today.AddDays(-20)),
                ReturnDate = Midnight(DueDate),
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
