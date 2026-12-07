using AwesomeAssertions;
using Microsoft.EntityFrameworkCore;
using NyriaNest.Api.Tests.TestSupport;
using NyriaNest.Domain.Constants;
using NyriaNest.Domain.Entities;
using NyriaNest.Domain.Enums;
using System.Net;
using System.Net.Http.Json;

namespace NyriaNest.Api.Tests.Api.Books;

/// <summary>
/// #83 step 5b: an admin marking a book Removed (or Lost) counts as deleting it for
/// readers. Reservations are cancelled, favorites removed, and everyone who had either
/// gets the same message as for a delete. E-books can't be lost. Someone else's book
/// follows the owner rule: notes (the reason) required, owner told, history row. A
/// restore tells only the owner.
/// </summary>
public class AdminStatusNotificationTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    // ---- Shared-library books ----

    [Fact]
    public async Task Removed_SharedBook_TellsWhoReservedAndWhoFavoritedIt_AndCancelsBoth()
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var reserver = await factory.CreateUserAsync();
        var favoriter = await factory.CreateUserAsync();
        var bystander = await factory.CreateUserAsync();
        var bookId = await factory.AddBookAsync(title: "Frankenstein", status: BookStatusEnum.Reserved);
        await factory.AddReservationAsync(bookId, reserver.Id);
        await factory.AddFavoriteAsync(bookId, favoriter.Id);

        var response = await SetStatusAsync(admin, bookId, BookStatusEnum.Removed, "Copyright question");

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        (await factory.MessagesOf(reserver.Id)).Should().Equal(
            "\"Frankenstein\" was removed from the shared library, so your request was cancelled.");
        (await factory.MessagesOf(favoriter.Id)).Should().Equal(
            "\"Frankenstein\" was removed from the shared library, so it was removed from your reading list.");
        (await factory.MessagesOf(bystander.Id)).Should().BeEmpty();
        (await factory.ReservationCountOf(bookId)).Should().Be(0);
        (await FavoriteCountOf(bookId)).Should().Be(0);
        (await BookAsync(bookId)).BookStatus.Should().Be(BookStatusEnum.Removed);
    }

    [Fact]
    public async Task Lost_SharedBook_Returns400_AndChangesNothing()
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var favoriter = await factory.CreateUserAsync();
        var bookId = await factory.AddBookAsync(title: "An E-book Can't Go Missing");
        await factory.AddFavoriteAsync(bookId, favoriter.Id);

        var response = await SetStatusAsync(admin, bookId, BookStatusEnum.Lost, "Gone");

        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await response.Content.ReadAsStringAsync(Ct)).Should().Contain("E-books can't be lost.");
        (await BookAsync(bookId)).AdminStatus.Should().BeNull();
        (await FavoriteCountOf(bookId)).Should().Be(1);
        (await factory.MessagesOf(favoriter.Id)).Should().BeEmpty();
    }

    [Fact]
    public async Task Removed_ThenDeleted_TellsNoOneASecondTime()
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var favoriter = await factory.CreateUserAsync();
        var bookId = await factory.AddBookAsync(title: "Taken Down, Then Gone");
        await factory.AddFavoriteAsync(bookId, favoriter.Id);

        const string removedMessage =
            "\"Taken Down, Then Gone\" was removed from the shared library, so it was removed from your reading list.";

        (await SetStatusAsync(admin, bookId, BookStatusEnum.Removed, null)).StatusCode.Should().Be(HttpStatusCode.OK);
        (await factory.MessagesOf(favoriter.Id)).Should().Equal(removedMessage); // told at Removed...
        var delete = await admin.DeleteAsync($"api/Book/{bookId}", Ct);

        delete.StatusCode.Should().Be(HttpStatusCode.OK, await delete.Content.ReadAsStringAsync(Ct));
        (await factory.MessagesOf(favoriter.Id)).Should().Equal(removedMessage); // ...and not again at the delete
    }

    [Fact]
    public async Task Restore_SharedBook_TellsNoOne()
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var favoriter = await factory.CreateUserAsync();
        var bookId = await factory.AddBookAsync(title: "Back Again");
        await factory.AddFavoriteAsync(bookId, favoriter.Id);
        (await SetStatusAsync(admin, bookId, BookStatusEnum.Removed, null)).StatusCode.Should().Be(HttpStatusCode.OK);

        var response = await admin.DeleteAsync($"api/Book/{bookId}/admin-status", Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        (await BookAsync(bookId)).AdminStatus.Should().BeNull();
        (await factory.MessagesOf(favoriter.Id)).Should().ContainSingle("only the Removed message, nothing on restore");
    }

    // #93: there's nothing to restore, so nothing is written and no one is told
    [Theory]
    [InlineData("someone else's")]
    [InlineData("the admin's own")]
    [InlineData("shared")]
    public async Task Restore_ABookThatIsntRemovedOrLost_Returns400_WritesNoHistory_AndTellsNoOne(string whose)
    {
        var (admin, me) = await factory.LoginAsAsync(Roles.Admin);
        var owner = await factory.CreateUserAsync();
        var ownerId = whose switch { "someone else's" => owner.Id, "the admin's own" => me.Id, _ => null };
        var bookId = await factory.AddBookAsync(ownerId, title: "Never Taken Down");

        var response = await RestoreAsync(admin, bookId, "Removed by mistake");

        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await response.Content.ReadAsStringAsync(Ct)).Should().Contain("isn't removed or lost");
        var book = await BookAsync(bookId);
        book.AdminStatus.Should().BeNull();
        book.BookStatus.Should().Be(BookStatusEnum.Available);
        (await factory.HistoryOf(bookId)).Should().BeEmpty();
        (await factory.MessagesOf(owner.Id)).Should().BeEmpty();
        (await factory.MessagesOf(me.Id)).Should().BeEmpty();
    }

    // ---- Someone else's book: the owner rule ----

    [Theory]
    [InlineData(BookStatusEnum.Removed, null)]
    [InlineData(BookStatusEnum.Removed, "  ")]
    [InlineData(BookStatusEnum.Lost, null)]
    [InlineData(BookStatusEnum.Lost, "  ")]
    public async Task SomeoneElsesBook_WithoutNotes_Returns400_ChangesNothing_AndTellsNoOne(BookStatusEnum status, string? notes)
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var owner = await factory.CreateUserAsync();
        var favoriter = await factory.CreateUserAsync();
        var bookId = await factory.AddBookAsync(owner.Id, title: "Alma's Rebecca");
        await factory.AddFavoriteAsync(bookId, favoriter.Id);

        var response = await SetStatusAsync(admin, bookId, status, notes);

        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await BookAsync(bookId)).AdminStatus.Should().BeNull();
        (await FavoriteCountOf(bookId)).Should().Be(1);
        (await factory.MessagesOf(owner.Id)).Should().BeEmpty();
        (await factory.MessagesOf(favoriter.Id)).Should().BeEmpty();
    }

    // The others are told what happened: removed, or (#134) marked as lost.
    // The owner's history says an admin did it (#93).
    [Theory]
    [InlineData(BookStatusEnum.Removed, "removed", "was removed", "Removed by an admin: Reported by the owner")]
    [InlineData(BookStatusEnum.Lost, "lost", "was marked as lost", "Marked lost by an admin: Reported by the owner")]
    public async Task SomeoneElsesBook_WithNotes_TellsTheOwnerWhyOnce_TellsTheOthers_AndWritesHistory(BookStatusEnum status,
        string word, string whatHappened, string historyNote)
    {
        var (admin, me) = await factory.LoginAsAsync(Roles.Admin);
        var owner = await factory.CreateUserAsync();
        var reserver = await factory.CreateUserAsync();
        var favoriter = await factory.CreateUserAsync();
        var bookId = await factory.AddBookAsync(owner.Id, title: "Alma's Hobbit");
        await factory.AddFavoriteAsync(bookId, owner.Id); // the owner's reading list: no second message
        await factory.AddReservationAsync(bookId, reserver.Id); // left over from before owned books were guarded
        await factory.AddFavoriteAsync(bookId, favoriter.Id);

        var response = await SetStatusAsync(admin, bookId, status, "Reported by the owner");

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        var ownerNotification = (await factory.NotificationsOf(owner.Id)).Should().ContainSingle().Subject;
        ownerNotification.Message.Should().Be($"An admin marked your book \"Alma's Hobbit\" as {word}. Reason: Reported by the owner");
        ownerNotification.Type.Should().Be(NotificationType.BookStatusChangedByAdmin);
        ownerNotification.BookId.Should().Be(bookId); // the book still exists, so it can be linked
        (await factory.MessagesOf(reserver.Id)).Should().Equal($"\"Alma's Hobbit\" {whatHappened}, so your request was cancelled.");
        (await factory.MessagesOf(favoriter.Id)).Should().Equal($"\"Alma's Hobbit\" {whatHappened}, so it was removed from your reading list.");
        (await factory.HistoryOf(bookId)).Should().Contain(h =>
            h.UserId == me.Id && h.BookStatus == status && h.Notes == historyNote);
    }

    [Fact]
    public async Task Removed_TheAdminsOwnBook_NeedsNoNotes_AndTellsTheOthers()
    {
        var (admin, me) = await factory.LoginAsAsync(Roles.Admin);
        var favoriter = await factory.CreateUserAsync();
        var bookId = await factory.AddBookAsync(me.Id, title: "The Admin's Own Book");
        await factory.AddFavoriteAsync(bookId, favoriter.Id);

        var response = await SetStatusAsync(admin, bookId, BookStatusEnum.Removed, null);

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        (await factory.MessagesOf(favoriter.Id)).Should().Equal("\"The Admin's Own Book\" was removed, so it was removed from your reading list.");
        (await factory.MessagesOf(me.Id)).Should().BeEmpty();
    }

    [Theory]
    [InlineData(null)]
    [InlineData("  ")]
    public async Task Restore_SomeoneElsesBook_WithoutNotes_Returns400_AndKeepsItRemoved(string? notes)
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var owner = await factory.CreateUserAsync();
        var bookId = await factory.AddBookAsync(owner.Id, title: "Still Hidden", status: BookStatusEnum.Removed, takenDown: BookStatusEnum.Removed);

        var response = await RestoreAsync(admin, bookId, notes);

        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await BookAsync(bookId)).AdminStatus.Should().Be(BookStatusEnum.Removed);
        (await factory.MessagesOf(owner.Id)).Should().BeEmpty();
    }

    [Fact]
    public async Task Restore_SomeoneElsesBook_WithNotes_TellsTheOwnerWhy_AndWritesHistory()
    {
        var (admin, me) = await factory.LoginAsAsync(Roles.Admin);
        var owner = await factory.CreateUserAsync();
        var bookId = await factory.AddBookAsync(owner.Id, title: "Found Again", status: BookStatusEnum.Removed, takenDown: BookStatusEnum.Removed);

        var response = await RestoreAsync(admin, bookId, "Removed by mistake");

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        (await BookAsync(bookId)).AdminStatus.Should().BeNull();
        var ownerNotification = (await factory.NotificationsOf(owner.Id)).Should().ContainSingle().Subject;
        ownerNotification.Message.Should().Be("An admin restored your book \"Found Again\". Reason: Removed by mistake");
        ownerNotification.Type.Should().Be(NotificationType.BookStatusChangedByAdmin);
        ownerNotification.BookId.Should().Be(bookId);
        (await factory.HistoryOf(bookId)).Should().Contain(h => h.UserId == me.Id && h.Notes == "Restored by an admin: Removed by mistake");
    }

    // ---- Someone else's book lent to a name (#83 step 8e) ----
    // The loan is the owner's own note of who has it: Removed is a flag on the book and
    // leaves the loan alone, so after a restore the book is lent as before.
    // Lost ends it (#134), as when the owner marks it lost: see the lost tests below.

    [Fact]
    public async Task SomeoneElsesBook_LentToAName_RemovedAndRestored_KeepsTheLoan()
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var owner = await factory.CreateUserAsync();
        var bookId = await factory.AddBookAsync(owner.Id, title: "Lent to Ruth", status: BookStatusEnum.CheckedOut);
        await factory.AddLoanAsync(bookId, borrowerName: "Ruth (neighbour)");

        var takeDown = await SetStatusAsync(admin, bookId, BookStatusEnum.Removed, "Inappropriate content");

        takeDown.StatusCode.Should().Be(HttpStatusCode.OK, await takeDown.Content.ReadAsStringAsync(Ct));
        var takenDown = await BookAsync(bookId);
        takenDown.AdminStatus.Should().Be(BookStatusEnum.Removed);
        takenDown.BookStatus.Should().Be(BookStatusEnum.Removed);
        (await factory.LoanOrNullOf(bookId))!.BorrowerName.Should().Be("Ruth (neighbour)");

        var restore = await RestoreAsync(admin, bookId, "Removed by mistake");

        restore.StatusCode.Should().Be(HttpStatusCode.OK, await restore.Content.ReadAsStringAsync(Ct));
        var restored = await BookAsync(bookId);
        restored.AdminStatus.Should().BeNull();
        restored.BookStatus.Should().Be(BookStatusEnum.CheckedOut); // lent as before
        (await factory.LoanOrNullOf(bookId))!.BorrowerName.Should().Be("Ruth (neighbour)");
    }

    // ---- Lost on a lent book (#134): the same rule as when the owner marks it lost ----
    // A lent book can get lost too, and that doesn't make it returned: the loan ends, whoever has it,
    // and the history says who had it. The admin's reason is the note.

    [Fact]
    public async Task Lost_SomeoneElsesBook_LentToAName_EndsTheLoan_AndNamesThemInTheHistory()
    {
        var (admin, me) = await factory.LoginAsAsync(Roles.Admin);
        var owner = await factory.CreateUserAsync();
        var bookId = await factory.AddBookAsync(owner.Id, title: "Lent to Ruth", status: BookStatusEnum.CheckedOut);
        await factory.AddLoanAsync(bookId, borrowerName: "Ruth (neighbour)");

        var response = await SetStatusAsync(admin, bookId, BookStatusEnum.Lost, "Reported by the owner");

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        (await BookAsync(bookId)).BookStatus.Should().Be(BookStatusEnum.Lost);
        (await factory.LoanOrNullOf(bookId)).Should().BeNull();
        (await factory.HistoryOf(bookId)).Should().ContainSingle(h => h.BookStatus == BookStatusEnum.Lost)
            .Which.Should().Match<StatusHistoryItem>(h =>
                h.UserId == me.Id && h.Notes == "Marked lost by an admin while lent to Ruth (neighbour): Reported by the owner");

        // Found again by a restore: back on the shelf, not lent
        var restore = await RestoreAsync(admin, bookId, "It turned up");

        restore.StatusCode.Should().Be(HttpStatusCode.OK, await restore.Content.ReadAsStringAsync(Ct));
        (await BookAsync(bookId)).BookStatus.Should().Be(BookStatusEnum.Available);
    }

    [Fact]
    public async Task Lost_SomeoneElsesBook_LentToAFriend_EndsTheLoan_AndTellsThem()
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var owner = await factory.CreateUserAsync();
        var friend = await factory.CreateUserAsync();
        var bookId = await factory.AddBookAsync(owner.Id, title: "Lent to a friend", status: BookStatusEnum.CheckedOut);
        await factory.AddLoanAsync(bookId, borrowerId: friend.Id);

        var response = await SetStatusAsync(admin, bookId, BookStatusEnum.Lost, "Reported by the owner");

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        (await BookAsync(bookId)).BookStatus.Should().Be(BookStatusEnum.Lost);
        (await factory.LoanOrNullOf(bookId)).Should().BeNull();
        (await factory.MessagesOf(friend.Id)).Should().Equal(
            "\"Lent to a friend\" was marked as lost, so your loan was cancelled.");
        (await factory.MessagesOf(owner.Id)).Should().Equal(
            "An admin marked your book \"Lent to a friend\" as lost. Reason: Reported by the owner");
        (await factory.HistoryOf(bookId)).Should().Contain(h => h.BookStatus == BookStatusEnum.Lost
            && h.Notes == $"Marked lost by an admin while lent to {friend.UserName}: Reported by the owner");
    }

    // Removed still waits for a friend's loan: taking a book down isn't a way to end one (#85)
    [Fact]
    public async Task Book_LentToAMember_StillCantBeTakenDown()
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var owner = await factory.CreateUserAsync();
        var borrower = await factory.CreateUserAsync();
        var bookId = await factory.AddBookAsync(owner.Id, title: "Lent to a member", status: BookStatusEnum.CheckedOut);
        await factory.AddLoanAsync(bookId, borrowerId: borrower.Id);

        var response = await SetStatusAsync(admin, bookId, BookStatusEnum.Removed, "Inappropriate content");

        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await response.Content.ReadAsStringAsync(Ct)).Should().Contain("This book is checked out. Return it first.");
        (await BookAsync(bookId)).AdminStatus.Should().BeNull();
        (await factory.LoanOrNullOf(bookId))!.UserId.Should().Be(borrower.Id);
    }

    // ---- Helpers ----

    private Task<HttpResponseMessage> SetStatusAsync(HttpClient client, int bookId, BookStatusEnum status, string? notes) =>
        client.PutAsJsonAsync($"api/Book/{bookId}/admin-status", new { status, notes }, Ct);

    private Task<HttpResponseMessage> RestoreAsync(HttpClient client, int bookId, string? notes)
    {
        var request = new HttpRequestMessage(HttpMethod.Delete, $"api/Book/{bookId}/admin-status")
        {
            Content = JsonContent.Create(new { notes }),
        };
        return client.SendAsync(request, Ct);
    }

    private Task<Book> BookAsync(int bookId) => factory.WithDbAsync(db =>
        db.Books.AsNoTracking().SingleAsync(b => b.BookId == bookId, Ct));

    private Task<int> FavoriteCountOf(int bookId) => factory.WithDbAsync(db =>
        db.ReadingListItems.CountAsync(f => f.BookId == bookId, Ct));
}
