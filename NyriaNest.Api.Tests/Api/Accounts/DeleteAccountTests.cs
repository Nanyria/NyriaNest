using AwesomeAssertions;
using Microsoft.EntityFrameworkCore;
using Moq;
using NyriaNest.Api.Tests.TestSupport;
using NyriaNest.Domain.Constants;
using NyriaNest.Domain.Entities;
using NyriaNest.Domain.Enums;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;

namespace NyriaNest.Api.Tests.Api.Accounts;

/// <summary>
/// #90: deleting an account anonymises it, as #78 decided ("Deleting an account"). Each test runs
/// twice: the user deletes their own account, and an admin deletes it; both go through the same code.
///
/// | What                                             | After deleting                             |
/// |--------------------------------------------------|--------------------------------------------|
/// | Login, name, email, bio, picture, roles          | removed; the row stays as "Deleted user"   |
/// | Ratings                                          | kept, shown as "Deleted user"              |
/// | Review header and text                           | cleared                                    |
/// | Their books, friendships, open requests          | deleted; the people waiting are notified   |
/// | Finished requests in other people's libraries    | kept, shown as "Deleted user"              |
/// | A friend's book they still have                  | the loan ends; the owner is notified       |
/// | Their notifications and reading list             | deleted                                    |
/// | Profile picture and their books' EPUB files      | deleted from storage                       |
/// | Manage users                                     | hidden; the details page gives 404         |
/// </summary>
public class DeleteAccountTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    // ---- The account itself ----

    [Theory]
    [InlineData(DeletedBy.Themselves)]
    [InlineData(DeletedBy.Admin)]
    public async Task Deleted_TheUserCantLogIn_AndTheirOldTokenIsRefused(DeletedBy by)
    {
        var user = await factory.CreateUserAsync();
        var oldToken = await factory.GetTokenAsync(user.UserName!);

        var response = await factory.DeleteAccountAsync(user, by);

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        (await factory.CanLogInAsync(user.UserName!, TestAuth.Password)).Should().BeFalse();
        var client = factory.CreateClient();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", oldToken);
        (await client.GetAsync("api/UserActions/me", Ct)).StatusCode.Should().Be(HttpStatusCode.Unauthorized);
    }

    [Theory]
    [InlineData(DeletedBy.Themselves)]
    [InlineData(DeletedBy.Admin)]
    public async Task Deleted_TheRowStays_WithNoPersonalFieldLeft(DeletedBy by)
    {
        var user = await factory.CreateUserAsync();
        await factory.WithDbAsync(async db =>
        {
            var row = await db.Users.SingleAsync(u => u.Id == user.Id, Ct);
            row.Bio = "About me";
            row.PhoneNumber = "0701234567";
            row.ProfilePictureUrl = $"api/avatars/{user.Id}/me.png";
            await db.SaveChangesAsync(Ct);
        });

        var response = await factory.DeleteAccountAsync(user, by);

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        var row = await factory.WithDbAsync(db => db.Users.AsNoTracking().SingleOrDefaultAsync(u => u.Id == user.Id, Ct));
        row.Should().NotBeNull("the row stays, so other people's data still makes sense");
        row!.UserName.Should().NotBe(user.UserName);
        row.Email.Should().BeNull();
        row.PhoneNumber.Should().BeNull();
        row.PasswordHash.Should().BeNull();
        row.FirstName.Should().BeEmpty();
        row.LastName.Should().BeEmpty();
        row.Bio.Should().BeNull();
        row.ProfilePictureUrl.Should().BeNull();
        (await factory.RolesOfAsync(user.Id)).Should().BeEmpty();
    }

    // ---- Reviews and ratings ----

    [Theory]
    [InlineData(DeletedBy.Themselves)]
    [InlineData(DeletedBy.Admin)]
    public async Task Deleted_TheirRatingStays_AsDeletedUser_AndTheReviewTextIsGone(DeletedBy by)
    {
        var user = await factory.CreateUserAsync();
        var reviewId = await factory.AddReviewAsync(user.Id, rating: 4);
        var bookId = (await factory.WithDbAsync(db => db.ReviewItems.Where(r => r.Id == reviewId).Select(r => r.BookId).SingleAsync(Ct)))!.Value;

        var response = await factory.DeleteAccountAsync(user, by);

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        var review = await factory.WithDbAsync(db => db.ReviewItems.AsNoTracking()
            .SingleOrDefaultAsync(r => r.Id == reviewId, Ct));
        review.Should().NotBeNull("the review row carries the rating");
        review!.ReviewHeader.Should().BeNull();
        review.ReviewText.Should().BeNull();
        review.Rating.Should().Be(4);

        var shown = await ResultOf(await factory.CreateClient().GetAsync($"api/books/{bookId}/reviews", Ct));
        var only = shown.EnumerateArray().Should().ContainSingle().Subject;
        only.GetProperty("userName").GetString().Should().Be(AccountDeletion.DeletedUserName);
    }

    // #187: reviews belong to the work, so a review of their own book no longer goes with
    // the book: like any other, it keeps its stars and loses its text
    [Theory]
    [InlineData(DeletedBy.Themselves)]
    [InlineData(DeletedBy.Admin)]
    public async Task Deleted_TheirRatingOfTheirOwnBook_StaysWithTheWork(DeletedBy by)
    {
        var user = await factory.CreateUserAsync();
        var ownBook = await factory.AddBookAsync(user.Id, title: $"Own {Guid.NewGuid():N}");
        var reviewId = await factory.AddReviewAsync(user.Id, rating: 9, bookId: ownBook);

        var response = await factory.DeleteAccountAsync(user, by);

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        var review = await factory.WithDbAsync(db => db.ReviewItems.AsNoTracking()
            .SingleOrDefaultAsync(r => r.Id == reviewId, Ct));
        review.Should().NotBeNull("the rating belongs to the work, not to the deleted book");
        review!.BookId.Should().BeNull();
        review.ReviewHeader.Should().BeNull();
        review.ReviewText.Should().BeNull();
        review.Rating.Should().Be(9);
    }

    // ---- Their own books, friendships and requests ----

    [Theory]
    [InlineData(DeletedBy.Themselves)]
    [InlineData(DeletedBy.Admin)]
    public async Task Deleted_TheirBooksFriendshipsAndOpenRequestsAreGone(DeletedBy by)
    {
        var user = await factory.CreateUserAsync();
        var friend = await factory.CreateUserAsync();
        await factory.BefriendAsync(friend, user);
        var ownBookId = await factory.AddBookAsync(user.Id, "Mine");
        var friendsBookId = await factory.AddBookAsync(friend.Id, "The friend's");
        await RequestAsync(friendsBookId, user, BorrowRequestStatus.Requested);

        var response = await factory.DeleteAccountAsync(user, by);

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        await factory.WithDbAsync(async db =>
        {
            (await db.Books.AnyAsync(b => b.BookId == ownBookId, Ct)).Should().BeFalse();
            (await db.Friendships.AnyAsync(f => f.RequesterId == user.Id || f.AddresseeId == user.Id, Ct)).Should().BeFalse();
            (await db.BorrowRequests.AnyAsync(r => r.BorrowerId == user.Id, Ct)).Should().BeFalse();
            (await db.Books.AnyAsync(b => b.BookId == friendsBookId, Ct)).Should().BeTrue();
        });
    }

    [Theory]
    [InlineData(DeletedBy.Themselves)]
    [InlineData(DeletedBy.Admin)]
    public async Task Deleted_ThePeopleWaitingForTheirBooks_AreNotified(DeletedBy by)
    {
        var user = await factory.CreateUserAsync();
        var asking = await factory.CreateUserAsync();
        var queued = await factory.CreateUserAsync();
        var bookId = await factory.AddBookAsync(user.Id, "Wanted");
        await RequestAsync(bookId, asking, BorrowRequestStatus.Requested);
        await factory.AddReservationAsync(bookId, queued.Id); // a friend in the queue holds a reservation (#85)

        var response = await factory.DeleteAccountAsync(user, by);

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        (await factory.MessagesOf(asking.Id)).Should().ContainSingle(m => m.Contains("Wanted"));
        (await factory.MessagesOf(queued.Id)).Should().ContainSingle(m => m.Contains("Wanted"));
    }

    // ---- Other people's libraries ----

    [Theory]
    [InlineData(DeletedBy.Themselves)]
    [InlineData(DeletedBy.Admin)]
    public async Task Deleted_TheirFinishedRequests_InAFriendsLibrary_StayAsDeletedUser(DeletedBy by)
    {
        var user = await factory.CreateUserAsync();
        var friend = await factory.CreateUserAsync();
        var bookId = await factory.AddBookAsync(friend.Id, "Borrowed before");
        var requestId = await RequestAsync(bookId, user, BorrowRequestStatus.Lent);

        var response = await factory.DeleteAccountAsync(user, by);

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var requests = await ResultOf(await admin.GetAsync($"api/Book/{bookId}/borrow-requests", Ct));
        var request = requests.EnumerateArray().Should().ContainSingle(r => r.GetProperty("id").GetInt32() == requestId).Subject;
        request.GetProperty("borrowerUserName").GetString().Should().Be(AccountDeletion.DeletedUserName);
    }

    [Theory]
    [InlineData(DeletedBy.Themselves)]
    [InlineData(DeletedBy.Admin)]
    public async Task Deleted_AFriendsBookTheyHave_GoesBackToTheOwner_WhoIsNotified(DeletedBy by)
    {
        var user = await factory.CreateUserAsync();
        var friend = await factory.CreateUserAsync();
        await factory.BefriendAsync(friend, user);
        var bookId = await factory.AddLentBookAsync(friend.Id, borrowerId: user.Id, title: "Still with them");
        await RequestAsync(bookId, user, BorrowRequestStatus.Lent);

        var response = await factory.DeleteAccountAsync(user, by);

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        (await factory.LoanOrNullOf(bookId)).Should().BeNull();
        (await factory.BookStatusOf(bookId)).Should().Be(BookStatusEnum.Available);
        (await factory.NotificationsOf(friend.Id, bookId)).Should().ContainSingle();
    }

    [Theory]
    [InlineData(DeletedBy.Themselves)]
    [InlineData(DeletedBy.Admin)]
    public async Task Deleted_StoredTextsThatNameThem_SayDeletedUser_AndOtherNamesStay(DeletedBy by)
    {
        // Notifications and history notes are stored as text, so the name is replaced in them.
        // Only the whole name: someone whose name starts with the same letters keeps theirs.
        var user = await factory.CreateUserAsync();
        var friend = await factory.CreateUserAsync();
        var longerName = user.UserName + "x";
        var bookId = await factory.AddBookAsync();
        var historyId = await factory.WithDbAsync(async db =>
        {
            db.NotificationItems.AddRange(
                new NotificationItem { UserId = friend.Id, Message = $"{user.UserName} asks to borrow \"A book\"." },
                new NotificationItem { UserId = friend.Id, Message = $"{longerName} asks to borrow \"Another book\"." });
            var history = new StatusHistoryItem
            {
                BookId = bookId,
                UserId = user.Id,
                BookStatus = BookStatusEnum.Reserved,
                Notes = $"Book reserved by {user.UserName}",
            };
            db.StatusHistoryItems.Add(history);
            await db.SaveChangesAsync(Ct);
            return history.StatusHistoryItemId;
        });

        var response = await factory.DeleteAccountAsync(user, by);

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        (await factory.MessagesOf(friend.Id)).Should().BeEquivalentTo(
            $"{AccountDeletion.DeletedUserName} asks to borrow \"A book\".",
            $"{longerName} asks to borrow \"Another book\".");
        (await factory.WithDbAsync(db => db.StatusHistoryItems.Where(h => h.StatusHistoryItemId == historyId)
            .Select(h => h.Notes).SingleAsync(Ct))).Should().Be($"Book reserved by {AccountDeletion.DeletedUserName}");
    }

    // ---- Their own data and files ----

    [Theory]
    [InlineData(DeletedBy.Themselves)]
    [InlineData(DeletedBy.Admin)]
    public async Task Deleted_TheirNotificationsReadingListAndReadingProgressAreGone(DeletedBy by)
    {
        var user = await factory.CreateUserAsync();
        var bookId = await factory.AddBookAsync();
        await factory.AddFavoriteAsync(bookId, user.Id);
        await factory.AddReadingProgressAsync(bookId, user.Id, cfi: "epubcfi(/6/4!/4/2/1:0)", fraction: 0.3);
        await factory.WithDbAsync(async db =>
        {
            db.NotificationItems.Add(new NotificationItem { UserId = user.Id, Message = "Something happened" });
            await db.SaveChangesAsync(Ct);
        });

        var response = await factory.DeleteAccountAsync(user, by);

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        (await factory.NotificationsOf(user.Id)).Should().BeEmpty();
        (await factory.WithDbAsync(db => db.ReadingListItems.AnyAsync(r => r.UserId == user.Id, Ct))).Should().BeFalse();
        (await factory.WithDbAsync(db => db.ReadingProgress.AnyAsync(p => p.UserId == user.Id, Ct))).Should().BeFalse();
    }

    [Theory]
    [InlineData(DeletedBy.Themselves)]
    [InlineData(DeletedBy.Admin)]
    public async Task Deleted_TheirPictureAndTheirBooksEpubFiles_AreDeletedFromStorage(DeletedBy by)
    {
        var user = await factory.CreateUserAsync();
        var pictureKey = $"avatars/{user.Id}/me.png";
        var epubKey = $"epubs/{Guid.NewGuid():N}.epub";
        await factory.WithDbAsync(async db =>
        {
            (await db.Users.SingleAsync(u => u.Id == user.Id, Ct)).ProfilePictureUrl = "api/" + pictureKey;
            await db.SaveChangesAsync(Ct);
        });
        await factory.AddBookAsync(user.Id, "My e-book", type: BookTypeEnums.EBook, setup: b => b.EpubFileKey = epubKey);

        var response = await factory.DeleteAccountAsync(user, by);

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        factory.FileStorage.Verify(s => s.DeleteAsync(pictureKey, It.IsAny<CancellationToken>()), Times.Once);
        factory.FileStorage.Verify(s => s.DeleteAsync(epubKey, It.IsAny<CancellationToken>()), Times.Once);
    }

    // ---- Manage users ----

    [Theory]
    [InlineData(DeletedBy.Themselves)]
    [InlineData(DeletedBy.Admin)]
    public async Task Deleted_IsHiddenFromManageUsers_AndTheDetailsPageGives404(DeletedBy by)
    {
        var user = await factory.CreateUserAsync();

        var response = await factory.DeleteAccountAsync(user, by);

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var users = await ResultOf(await admin.GetAsync("api/User", Ct));
        users.EnumerateArray().Should().NotContain(u => u.GetProperty("userId").GetString() == user.Id);
        (await admin.GetAsync($"api/User/{user.Id}", Ct)).StatusCode.Should().Be(HttpStatusCode.NotFound);
    }

    // ---- Deleting my own account ----

    [Fact]
    public async Task DeletingMyAccount_WithAWrongPassword_IsRefused_AndChangesNothing()
    {
        var user = await factory.CreateUserAsync();

        var response = await factory.DeleteAccountAsync(user, DeletedBy.Themselves, password: "Not-My-Password-1!");

        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await factory.CanLogInAsync(user.UserName!, TestAuth.Password)).Should().BeTrue();
    }

    [Fact]
    public async Task DeletingMyAccount_AsASuperAdmin_IsRefused()
    {
        // Nobody may delete a SuperAdmin (UserAdminRulesTests), themselves included, so one is always left
        var superAdmin = await factory.CreateUserAsync(Roles.SuperAdmin);

        var response = await factory.DeleteAccountAsync(superAdmin, DeletedBy.Themselves);

        response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
        (await factory.CanLogInAsync(superAdmin.UserName!, TestAuth.Password)).Should().BeTrue();
    }

    [Fact]
    public async Task DeletingMyAccount_WithoutLoggingIn_Returns401()
    {
        var response = await factory.CreateClient().SendAsync(
            new HttpRequestMessage(HttpMethod.Delete, "api/UserActions/me") { Content = JsonContent.Create(new { password = TestAuth.Password }) }, Ct);

        response.StatusCode.Should().Be(HttpStatusCode.Unauthorized);
    }

    // ---- Helpers ----

    private static async Task<JsonElement> ResultOf(HttpResponseMessage response)
    {
        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        return await ApiResponses.ResultOf(response);
    }

    private Task<int> RequestAsync(int bookId, User borrower, BorrowRequestStatus status) => factory.WithDbAsync(async db =>
    {
        var request = new BorrowRequest
        {
            BookId = bookId,
            BorrowerId = borrower.Id,
            Status = status,
            RequestedAt = DateTime.UtcNow.AddDays(-2),
            AvailableAt = DateTime.UtcNow.AddDays(-2),
            AnsweredAt = status is BorrowRequestStatus.Requested or BorrowRequestStatus.Queued ? null : DateTime.UtcNow.AddDays(-1),
        };
        db.BorrowRequests.Add(request);
        await db.SaveChangesAsync(Ct);
        return request.Id;
    });
}
