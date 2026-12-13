using AwesomeAssertions;
using Microsoft.EntityFrameworkCore;
using NyriaNest.Api.Tests.TestSupport;
using NyriaNest.Domain.Constants;
using NyriaNest.Domain.Enums;
using System.Net;
using System.Net.Http.Json;

namespace NyriaNest.Api.Tests.Api.Books;

/// <summary>
/// #39 part B: deleting a book. A book someone has borrowed is deleted only after a confirm
/// (#85), whether the owner (DELETE api/my/books/{bookId}) or an admin (DELETE api/Book/{bookId})
/// deletes it; a book with only reservations can be, and its reservations go with it (decided in
/// #39). Deleting after the confirm is in FriendBookDeleteTests; who is told, and what they're
/// told, in BookRemovedNotificationTests (#75, #83).
/// </summary>
public class BookDeleteTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task Delete_ABookWithReservationsButNoLoan_RemovesTheBookItsReservationsAndItsReadersProgress()
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var first = await factory.CreateUserAsync();
        var second = await factory.CreateUserAsync();
        var bookId = await factory.AddBookAsync(status: BookStatusEnum.Reserved);
        await factory.AddReservationAsync(bookId, first.Id, daysAgo: 2);
        await factory.AddReservationAsync(bookId, second.Id, daysAgo: 1);
        await factory.AddReadingProgressAsync(bookId, first.Id, cfi: "epubcfi(/6/4!/4/2/1:0)", fraction: 0.3);

        var response = await admin.DeleteAsync($"api/Book/{bookId}", Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        (await factory.WithDbAsync(db => db.Books.AnyAsync(b => b.BookId == bookId, Ct))).Should().BeFalse();
        (await factory.ReservationCountOf(bookId)).Should().Be(0);
        (await factory.WithDbAsync(db => db.ReadingProgress.AnyAsync(p => p.BookId == bookId, Ct))).Should().BeFalse();
    }

    [Fact]
    public async Task Delete_OnlyRemovesThatBooksReservations()
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var reader = await factory.CreateUserAsync();
        var deleted = await factory.AddBookAsync(status: BookStatusEnum.Reserved);
        var kept = await factory.AddBookAsync(status: BookStatusEnum.Reserved);
        await factory.AddReservationAsync(deleted, reader.Id, daysAgo: 1);
        await factory.AddReservationAsync(kept, reader.Id, daysAgo: 1);

        var response = await admin.DeleteAsync($"api/Book/{deleted}", Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        (await factory.ReservationCountOf(kept)).Should().Be(1);
    }

    // Deleting it would end someone's loan, so it asks first, naming who has it, and changes nothing
    // (#85: was "Return this book before deleting it.")
    [Theory]
    [InlineData(false, false, false)] // the owner; lent to a name
    [InlineData(false, false, true)]  // the owner; lent to a friend
    [InlineData(true, false, false)]  // an admin, someone's book; lent to a name
    [InlineData(true, true, true)]    // an admin, a shared-library book; a member has it
    public async Task Delete_ALentBook_WithoutConfirming_Returns409_NamingTheBorrower_KeepsEverything_AndTellsNoOne(
        bool byAdmin, bool shared, bool toAMember)
    {
        var (client, me) = await factory.LoginAsAsync(byAdmin ? Roles.Admin : Roles.User);
        var owner = byAdmin ? await factory.CreateUserAsync() : me;
        var member = await factory.CreateUserAsync();
        var reader = await factory.CreateUserAsync();
        var favoriter = await factory.CreateUserAsync();
        var bookId = await factory.AddBookAsync(shared ? null : owner.Id, status: BookStatusEnum.CheckedOut);
        await factory.AddLoanAsync(bookId, borrowerId: toAMember ? member.Id : null, borrowerName: "Ruth (neighbour)");
        await factory.AddReservationAsync(bookId, reader.Id);
        await factory.AddFavoriteAsync(bookId, favoriter.Id);

        var response = byAdmin
            ? await DeleteWithBodyAsync(client, $"api/Book/{bookId}", shared ? new { } : new { reason = "Duplicate" })
            : await DeleteWithBodyAsync(client, $"api/my/books/{bookId}", new { });

        response.StatusCode.Should().Be(HttpStatusCode.Conflict);
        (await response.Content.ReadAsStringAsync(Ct)).Should()
            .Contain(toAMember ? member.UserName : "Ruth (neighbour)").And.Contain("Delete it anyway?");
        (await factory.WithDbAsync(db => db.Books.AnyAsync(b => b.BookId == bookId, Ct))).Should().BeTrue();
        (await factory.LoanCountOf(bookId)).Should().Be(1);
        (await factory.ReservationCountOf(bookId)).Should().Be(1);
        foreach (var user in new[] { owner, member, reader, favoriter })
            (await factory.MessagesOf(user.Id)).Should().BeEmpty();
    }

    // ---- Helpers ----

    private static Task<HttpResponseMessage> DeleteWithBodyAsync(HttpClient client, string url, object body) =>
        client.SendAsync(new HttpRequestMessage(HttpMethod.Delete, url) { Content = JsonContent.Create(body) }, Ct);
}
