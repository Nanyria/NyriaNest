using AwesomeAssertions;
using Microsoft.EntityFrameworkCore;
using NyriaNest.Api.Tests.TestSupport;
using NyriaNest.Domain.Constants;
using NyriaNest.Domain.Entities;
using NyriaNest.Domain.Enums;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json.Nodes;

namespace NyriaNest.Api.Tests.Api.Users;

/// <summary>
/// Security finding 4 (#48): what an Admin and a SuperAdmin may do to other users
/// through PUT api/User/updateAsAdmin/{userId} and DELETE api/User/{userId}.
///
/// | What                                   | Admin              | SuperAdmin                      |
/// |----------------------------------------|--------------------|---------------------------------|
/// | Name, username, email of a regular user| yes                | yes                             |
/// | Another Admin's or a SuperAdmin's      | no                 | yes, but not another SuperAdmin |
/// | Set someone's password                 | no                 | yes                             |
/// | Change a role                          | no                 | yes, but not their own          |
/// | Delete a user                          | regular users only | anyone except a SuperAdmin      |
/// </summary>
public class UserAdminRulesTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private const string NewPassword = "New-Password-456!";
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    // ---- Admin ----

    [Fact]
    public async Task Admin_CanRenameARegularUser()
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var target = await factory.CreateUserAsync(Roles.User);

        var response = await Update(admin, target.Id, new { firstName = "Renamed" });

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        (await FirstNameOf(target.Id)).Should().Be("Renamed");
    }

    [Fact]
    public async Task Admin_SendingTheUnchangedRole_IsNotARoleChange()
    {
        // The Manage users page sends the whole user, role included
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var target = await factory.CreateUserAsync(Roles.User);

        var response = await Update(admin, target.Id, new { firstName = "Renamed", role = Roles.User });

        response.StatusCode.Should().Be(HttpStatusCode.OK);
    }

    [Fact]
    public async Task Admin_CantSetARegularUsersPassword()
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var target = await factory.CreateUserAsync(Roles.User);

        var response = await Update(admin, target.Id, new { password = NewPassword });

        response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
        (await factory.CanLogInAsync(target.UserName!, TestAuth.Password)).Should().BeTrue();
    }

    [Fact]
    public async Task Admin_CantChangeARegularUsersRole()
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var target = await factory.CreateUserAsync(Roles.User);

        var response = await Update(admin, target.Id, new { role = Roles.Admin });

        response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
        (await factory.RolesOfAsync(target.Id)).Should().Equal(Roles.User);
    }

    [Fact]
    public async Task Admin_CantMakeThemselvesSuperAdmin()
    {
        var (admin, me) = await factory.LoginAsAsync(Roles.Admin);

        var response = await Update(admin, me.Id, new { role = Roles.SuperAdmin });

        response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
        (await factory.RolesOfAsync(me.Id)).Should().Equal(Roles.Admin);
    }

    [Theory]
    [InlineData(Roles.Admin)]
    [InlineData(Roles.SuperAdmin)]
    public async Task Admin_CantChangeAnAdminOrSuperAdmin(string targetRole)
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var target = await factory.CreateUserAsync(targetRole);

        var rename = await Update(admin, target.Id, new { firstName = "Hacked" });
        var password = await Update(admin, target.Id, new { password = NewPassword });

        rename.StatusCode.Should().Be(HttpStatusCode.Forbidden);
        password.StatusCode.Should().Be(HttpStatusCode.Forbidden);
        (await FirstNameOf(target.Id)).Should().Be("Test");
        (await factory.CanLogInAsync(target.UserName!, TestAuth.Password)).Should().BeTrue();
    }

    [Fact]
    public async Task Admin_CanDeleteARegularUser()
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var target = await factory.CreateUserAsync(Roles.User);

        var response = await admin.DeleteAsync($"api/User/{target.Id}", Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        (await IsAnonymised(target.Id)).Should().BeTrue("the row stays as \"Deleted user\" (#90)");
        (await factory.CanLogInAsync(target.UserName!, TestAuth.Password)).Should().BeFalse();
    }

    [Theory]
    [InlineData(Roles.Admin)]
    [InlineData(Roles.SuperAdmin)]
    public async Task Admin_CantDeleteAnAdminOrSuperAdmin(string targetRole)
    {
        // This is how the SuperAdmin got deleted from Manage users
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var target = await factory.CreateUserAsync(targetRole);

        var response = await admin.DeleteAsync($"api/User/{target.Id}", Ct);

        response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
        (await Exists(target.Id)).Should().BeTrue();
    }

    // ---- SuperAdmin ----

    [Fact]
    public async Task SuperAdmin_CanMakeAUserAdmin()
    {
        var (superAdmin, _) = await factory.LoginAsAsync(Roles.SuperAdmin);
        var target = await factory.CreateUserAsync(Roles.User);

        var response = await Update(superAdmin, target.Id, new { role = Roles.Admin });

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        (await factory.RolesOfAsync(target.Id)).Should().Equal(Roles.Admin);
    }

    [Fact]
    public async Task SuperAdmin_CanSetAUsersPassword()
    {
        var (superAdmin, _) = await factory.LoginAsAsync(Roles.SuperAdmin);
        var target = await factory.CreateUserAsync(Roles.Admin);

        var response = await Update(superAdmin, target.Id, new { password = NewPassword });

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        (await factory.CanLogInAsync(target.UserName!, NewPassword)).Should().BeTrue();
    }

    [Fact]
    public async Task SuperAdmin_CantChangeTheirOwnRole()
    {
        // Otherwise the only SuperAdmin could lock everyone out of user management
        var (superAdmin, me) = await factory.LoginAsAsync(Roles.SuperAdmin);

        var response = await Update(superAdmin, me.Id, new { role = Roles.User });

        response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
        (await factory.RolesOfAsync(me.Id)).Should().Equal(Roles.SuperAdmin);
    }

    [Fact]
    public async Task SuperAdmin_UnknownRole_Returns400()
    {
        var (superAdmin, _) = await factory.LoginAsAsync(Roles.SuperAdmin);
        var target = await factory.CreateUserAsync(Roles.User);

        var response = await Update(superAdmin, target.Id, new { role = "Overlord" });

        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await factory.RolesOfAsync(target.Id)).Should().Equal(Roles.User);
    }

    [Fact]
    public async Task SuperAdmin_CantChangeAnotherSuperAdmin()
    {
        var (superAdmin, _) = await factory.LoginAsAsync(Roles.SuperAdmin);
        var other = await factory.CreateUserAsync(Roles.SuperAdmin);

        var response = await Update(superAdmin, other.Id, new { password = NewPassword });

        response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
        (await factory.CanLogInAsync(other.UserName!, TestAuth.Password)).Should().BeTrue();
    }

    [Fact]
    public async Task SuperAdmin_CanDeleteAnAdmin()
    {
        var (superAdmin, _) = await factory.LoginAsAsync(Roles.SuperAdmin);
        var target = await factory.CreateUserAsync(Roles.Admin);

        var response = await superAdmin.DeleteAsync($"api/User/{target.Id}", Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        (await IsAnonymised(target.Id)).Should().BeTrue("the row stays as \"Deleted user\" (#90)");
        (await factory.CanLogInAsync(target.UserName!, TestAuth.Password)).Should().BeFalse();
    }

    [Fact]
    public async Task SuperAdmin_CantDeleteASuperAdmin_IncludingThemselves()
    {
        var (superAdmin, me) = await factory.LoginAsAsync(Roles.SuperAdmin);
        var other = await factory.CreateUserAsync(Roles.SuperAdmin);

        var deleteOther = await superAdmin.DeleteAsync($"api/User/{other.Id}", Ct);
        var deleteSelf = await superAdmin.DeleteAsync($"api/User/{me.Id}", Ct);

        deleteOther.StatusCode.Should().Be(HttpStatusCode.Forbidden);
        deleteSelf.StatusCode.Should().Be(HttpStatusCode.Forbidden);
        (await Exists(other.Id)).Should().BeTrue();
        (await Exists(me.Id)).Should().BeTrue();
    }

    // ---- Finding 3: no Identity internals in responses ----

    [Fact]
    public async Task GetAllUsers_ReturnsDtos_WithoutPasswordHashOrSecurityStamp()
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var someone = await factory.CreateUserAsync(Roles.User);

        var response = await admin.GetAsync("api/User", Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        var body = await response.Content.ReadAsStringAsync(Ct);
        body.Should().Contain($"\"userId\": \"{someone.Id}\"");
        AssertNoIdentityInternals(body);
        // #127: every user says when the account was made, for the newest/oldest sort
        var listed = JsonNode.Parse(body)!["result"]!.AsArray();
        listed.Should().OnlyContain(u => u!["createdAt"] != null);
        // #167: no reviews or history lists; they were always empty (other endpoints have them)
        listed.Should().OnlyContain(u => !u!.AsObject().ContainsKey("reviews") && !u.AsObject().ContainsKey("userHistory"));
    }

    [Fact]
    public async Task DeleteUser_ResponseHasNoPasswordHashOrSecurityStamp()
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var target = await factory.CreateUserAsync(Roles.User);

        var response = await admin.DeleteAsync($"api/User/{target.Id}", Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        AssertNoIdentityInternals(await response.Content.ReadAsStringAsync(Ct));
    }

    [Fact]
    public async Task DeleteUser_DeletesTheirOwnBooks_AndLeavesOtherBooksAlone()
    {
        // #83: a private shelf means nothing without its owner, and the borrower names on it
        // are personal data about people without accounts, so the books go with the account.
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var target = await factory.CreateUserAsync(Roles.User);
        var other = await factory.CreateUserAsync(Roles.User);
        var (ownBookId, othersBookId, sharedBookId) = await factory.WithDbAsync(async db =>
        {
            var own = TestData.Book("Target's book");
            own.OwnerId = target.Id;
            var others = TestData.Book("Other user's book");
            others.OwnerId = other.Id;
            var shared = TestData.Ebook("Shared e-book");
            db.Books.AddRange(own, others, shared);
            await db.SaveChangesAsync(Ct);

            // Lent by name, with a history entry that has no user, and on someone else's favourites and reading progress
            db.CheckOutItems.Add(new() { BookId = own.BookId, BorrowerName = "Anna", CheckOutDate = DateTime.UtcNow, ReturnDate = DateTime.UtcNow.AddDays(14) });
            db.StatusHistoryItems.Add(new() { BookId = own.BookId, BookStatus = BookStatusEnum.CheckedOut, Notes = "Lent to Anna" });
            db.ReadingListItems.Add(new() { BookId = own.BookId, UserId = other.Id, CreatedAt = DateTime.UtcNow });
            db.ReadingProgress.Add(new() { BookId = own.BookId, UserId = other.Id, State = ReadingState.Reading });
            await db.SaveChangesAsync(Ct);
            return (own.BookId, others.BookId, shared.BookId);
        });

        var response = await admin.DeleteAsync($"api/User/{target.Id}", Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        await factory.WithDbAsync(async db =>
        {
            (await db.Books.AnyAsync(b => b.BookId == ownBookId, Ct)).Should().BeFalse();
            (await db.CheckOutItems.AnyAsync(c => c.BookId == ownBookId, Ct)).Should().BeFalse();
            (await db.StatusHistoryItems.AnyAsync(h => h.BookId == ownBookId, Ct)).Should().BeFalse();
            (await db.ReadingListItems.AnyAsync(f => f.BookId == ownBookId, Ct)).Should().BeFalse();
            (await db.ReadingProgress.AnyAsync(p => p.BookId == ownBookId, Ct)).Should().BeFalse();
            (await db.Books.AnyAsync(b => b.BookId == othersBookId, Ct)).Should().BeTrue();
            (await db.Books.AnyAsync(b => b.BookId == sharedBookId, Ct)).Should().BeTrue();
        });
    }

    [Fact]
    public async Task DeleteUser_DeletesTheirFriendships_InBothDirections_AndLeavesOthersAlone()
    {
        // #84: the user FKs on Friendships are Restrict, so the delete must remove them on purpose.
        // #78 lists "their friendships" among what goes when an account goes.
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var target = await factory.CreateUserAsync(Roles.User);
        var anna = await factory.CreateUserAsync(Roles.User);
        var erik = await factory.CreateUserAsync(Roles.User);
        await factory.WithDbAsync(async db =>
        {
            db.Friendships.AddRange(
                new Friendship { RequesterId = target.Id, AddresseeId = anna.Id, Status = FriendshipStatus.Accepted },
                new Friendship { RequesterId = erik.Id, AddresseeId = target.Id, Status = FriendshipStatus.Pending },
                new Friendship { RequesterId = anna.Id, AddresseeId = erik.Id, Status = FriendshipStatus.Accepted });
            await db.SaveChangesAsync(Ct);
        });

        var response = await admin.DeleteAsync($"api/User/{target.Id}", Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        await factory.WithDbAsync(async db =>
        {
            (await db.Friendships.AnyAsync(f => f.RequesterId == target.Id || f.AddresseeId == target.Id, Ct)).Should().BeFalse();
            (await db.Friendships.AnyAsync(f => f.RequesterId == anna.Id && f.AddresseeId == erik.Id, Ct)).Should().BeTrue();
        });
    }

    [Fact]
    public async Task DeleteUser_DeletesTheirOpenBorrowRequests_KeepsFinishedOnes_AndThoseForTheirBooksGo()
    {
        // #90: the user's open requests go; finished ones stay in the owner's history, as "Deleted user".
        // Requests for the user's own books go with those books (Cascade, #85).
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var target = await factory.CreateUserAsync(Roles.User);
        var anna = await factory.CreateUserAsync(Roles.User);
        var erik = await factory.CreateUserAsync(Roles.User);
        var (annasBook, targetsBook) = await factory.WithDbAsync(async db =>
        {
            var annas = TestData.Book("Anna's book");
            annas.OwnerId = anna.Id;
            var targets = TestData.Book("Target's book");
            targets.OwnerId = target.Id;
            db.Books.AddRange(annas, targets);
            await db.SaveChangesAsync(Ct);
            db.BorrowRequests.AddRange(
                BorrowRequestFor(annas.BookId, target.Id, BorrowRequestStatus.Requested),
                BorrowRequestFor(annas.BookId, target.Id, BorrowRequestStatus.Declined),
                BorrowRequestFor(targets.BookId, anna.Id, BorrowRequestStatus.Requested),
                BorrowRequestFor(annas.BookId, erik.Id, BorrowRequestStatus.Requested));
            await db.SaveChangesAsync(Ct);
            return (annas.BookId, targets.BookId);
        });

        var response = await admin.DeleteAsync($"api/User/{target.Id}", Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        await factory.WithDbAsync(async db =>
        {
            (await db.BorrowRequests.Where(r => r.BorrowerId == target.Id).Select(r => r.Status).ToListAsync(Ct))
                .Should().Equal(BorrowRequestStatus.Declined);
            (await db.BorrowRequests.AnyAsync(r => r.BookId == targetsBook, Ct)).Should().BeFalse();
            (await db.BorrowRequests.AnyAsync(r => r.BookId == annasBook && r.BorrowerId == erik.Id, Ct)).Should().BeTrue();
        });
    }

    private static BorrowRequest BorrowRequestFor(int bookId, string borrowerId, BorrowRequestStatus status) => new()
    {
        BookId = bookId,
        BorrowerId = borrowerId,
        Status = status,
        RequestedAt = DateTime.UtcNow,
        AvailableAt = DateTime.UtcNow,
    };

    private static void AssertNoIdentityInternals(string body)
    {
        foreach (var field in new[] { "passwordHash", "securityStamp", "concurrencyStamp", "\"password\"" })
            body.Should().NotContainEquivalentOf(field);
    }

    // ---- #56: editing a user keeps their loans, reservations and history ----

    [Fact]
    public async Task Admin_RenamingAUser_KeepsTheirLoansReservationsFavouritesAndHistory()
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var target = await factory.CreateUserAsync(Roles.User);
        await GiveUserLibraryDataAsync(target.Id);

        var response = await Update(admin, target.Id, new { firstName = "Renamed" });

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        (await LibraryDataOf(target.Id)).Should().Be(OneOfEach);
    }

    [Fact]
    public async Task Admin_SavingWhatManageUsersSends_KeepsTheUsersLibraryData()
    {
        // Manage users sends back the whole user from GET api/User, lists included
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var target = await factory.CreateUserAsync(Roles.User);
        await GiveUserLibraryDataAsync(target.Id);
        var listed = await admin.GetFromJsonAsync<JsonObject>("api/User", Ct);
        var user = listed!["result"]!.AsArray().Single(u => (string?)u!["userId"] == target.Id)!.AsObject();
        user["firstName"] = "Renamed";

        var response = await admin.PutAsJsonAsync($"api/User/updateAsAdmin/{target.Id}", user, Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        (await FirstNameOf(target.Id)).Should().Be("Renamed");
        (await LibraryDataOf(target.Id)).Should().Be(OneOfEach);
    }

    [Fact]
    public async Task UpdateAsAdmin_ReturnsTheUserAsAUserDto()
    {
        // Like GET api/User and DELETE: a UserDto, not the request DTO with entity lists
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var target = await factory.CreateUserAsync(Roles.User);

        var response = await Update(admin, target.Id, new { firstName = "Renamed" });

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        var body = await response.Content.ReadAsStringAsync(Ct);
        body.Should().Contain($"\"userId\": \"{target.Id}\"").And.Contain("\"firstName\": \"Renamed\"");
        body.Should().NotContainEquivalentOf("\"borrowedBooks\"");
        AssertNoIdentityInternals(body);
    }

    /// <summary>One loan, one reservation, one favourite and one history entry for the user.</summary>
    private Task GiveUserLibraryDataAsync(string userId) => factory.WithDbAsync(async db =>
    {
        var loaned = TestData.Book(status: BookStatusEnum.CheckedOut);
        var reserved = TestData.Book(status: BookStatusEnum.CheckedOut);
        db.Books.AddRange(loaned, reserved);
        await db.SaveChangesAsync(Ct);

        db.CheckOutItems.Add(new() { BookId = loaned.BookId, UserId = userId, CheckOutDate = DateTime.UtcNow, ReturnDate = DateTime.UtcNow.AddDays(14) });
        db.ReservationItems.Add(new() { BookId = reserved.BookId, UserId = userId, ReservationDate = DateTime.UtcNow });
        db.ReadingListItems.Add(new() { BookId = loaned.BookId, UserId = userId, CreatedAt = DateTime.UtcNow });
        db.StatusHistoryItems.Add(new() { BookId = loaned.BookId, UserId = userId, BookStatus = BookStatusEnum.CheckedOut });
        await db.SaveChangesAsync(Ct);
    });

    // A typed field, because names in a tuple literal passed to Should().Be(object) are ignored (CS8123)
    private static readonly (int Loans, int Reservations, int Favourites, int History) OneOfEach = (1, 1, 1, 1);

    private Task<(int Loans, int Reservations, int Favourites, int History)> LibraryDataOf(string userId) =>
        factory.WithDbAsync(async db => (
            await db.CheckOutItems.CountAsync(c => c.UserId == userId, Ct),
            await db.ReservationItems.CountAsync(r => r.UserId == userId, Ct),
            await db.ReadingListItems.CountAsync(f => f.UserId == userId, Ct),
            await db.StatusHistoryItems.CountAsync(h => h.UserId == userId, Ct)));

    // ---- Helpers ----

    private static Task<HttpResponseMessage> Update(HttpClient client, string userId, object body) =>
        client.PutAsJsonAsync($"api/User/updateAsAdmin/{userId}", body, Ct);

    private Task<string> FirstNameOf(string userId) => factory.WithDbAsync(db =>
        db.Users.Where(u => u.Id == userId).Select(u => u.FirstName).SingleAsync(Ct));

    private Task<bool> Exists(string userId) => factory.WithDbAsync(db =>
        db.Users.AnyAsync(u => u.Id == userId, Ct));

    // Deleting anonymises (#90): the row stays, without its login or personal fields. DeleteAccountTests has the rest.
    private Task<bool> IsAnonymised(string userId) => factory.WithDbAsync(db =>
        db.Users.AnyAsync(u => u.Id == userId && u.Email == null && u.PasswordHash == null, Ct));
}
