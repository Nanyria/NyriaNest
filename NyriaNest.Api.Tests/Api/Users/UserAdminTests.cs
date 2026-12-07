using AwesomeAssertions;
using Microsoft.EntityFrameworkCore;
using NyriaNest.Api.Tests.TestSupport;
using NyriaNest.Domain.Constants;
using NyriaNest.Domain.Enums;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using static NyriaNest.Api.Tests.TestSupport.ApiResponses;

namespace NyriaNest.Api.Tests.Api.Users;

/// <summary>
/// #116: pins down creating an admin, getting one user and a user's history (api/User)
/// before UserService moves to UserAdminService. Creating an admin with an email or username
/// another account already has is turned down with 400 and a message.
/// </summary>
public class UserAdminTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    // ---- create-admin ----

    [Fact]
    public async Task CreateAdmin_AsSuperAdmin_CreatesAnAdminWhoCanLogIn()
    {
        var (superAdmin, _) = await factory.LoginAsAsync(Roles.SuperAdmin);
        var name = NewName();

        var response = await CreateAdmin(superAdmin, name, Roles.Admin);

        response.StatusCode.Should().Be(HttpStatusCode.Created);
        var userId = await IdOf(name);
        (await factory.RolesOfAsync(userId!)).Should().Equal(Roles.Admin);
        using var asNewAdmin = factory.CreateClient();
        asNewAdmin.DefaultRequestHeaders.Authorization = new("Bearer", await factory.GetTokenAsync(name));
        (await asNewAdmin.GetAsync("api/User", Ct)).StatusCode.Should().Be(HttpStatusCode.OK);
    }

    [Fact]
    public async Task CreateAdmin_AsAdmin_Returns403_AndCreatesNoAccount()
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var name = NewName();

        var response = await CreateAdmin(admin, name, Roles.Admin);

        response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
        (await IdOf(name)).Should().BeNull();
    }

    [Fact]
    public async Task CreateAdmin_WithAnUnknownRole_Returns400_AndCreatesNoAccount()
    {
        var (superAdmin, _) = await factory.LoginAsAsync(Roles.SuperAdmin);
        var name = NewName();

        var response = await CreateAdmin(superAdmin, name, "Wizard");

        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await IdOf(name)).Should().BeNull();
    }

    // #122: the response used to echo the request, password included
    [Fact]
    public async Task CreateAdmin_ReturnsTheNewAdminAsAUserDto_WithoutThePassword()
    {
        var (superAdmin, _) = await factory.LoginAsAsync(Roles.SuperAdmin);
        var name = NewName();
        var before = DateTime.UtcNow;

        var response = await CreateAdmin(superAdmin, name, Roles.Admin);

        response.StatusCode.Should().Be(HttpStatusCode.Created);
        var body = await response.Content.ReadAsStringAsync(Ct);
        var result = JsonDocument.Parse(body).RootElement.GetProperty("result");
        result.GetProperty("userId").GetString().Should().Be(await IdOf(name));
        // #127: when the account was made, for Manage users' newest/oldest sort
        result.GetProperty("createdAt").GetDateTimeOffset().UtcDateTime
            .Should().BeOnOrAfter(before).And.BeOnOrBefore(DateTime.UtcNow);
        foreach (var field in new[] { "password", "passwordHash", "securityStamp" })
            body.Should().NotContainEquivalentOf($"\"{field}\"");
    }

    [Fact]
    public async Task CreateAdmin_WithATakenEmail_Returns400_AndCreatesNoAccount()
    {
        var existing = await factory.CreateUserAsync();
        var (superAdmin, _) = await factory.LoginAsAsync(Roles.SuperAdmin);

        var response = await CreateAdmin(superAdmin, NewName(), Roles.Admin, email: existing.Email!);

        await ShouldBeTurnedDown(response, "Email already exists.");
        (await factory.AccountsWithEmail(existing.Email!)).Should().Be(1);
    }

    [Fact]
    public async Task CreateAdmin_WithATakenUserName_Returns400_AndCreatesNoAccount()
    {
        var existing = await factory.CreateUserAsync();
        var (superAdmin, _) = await factory.LoginAsAsync(Roles.SuperAdmin);
        var email = $"{NewName()}@test.local";

        var response = await CreateAdmin(superAdmin, existing.UserName!, Roles.Admin, email);

        await ShouldBeTurnedDown(response, "UserName already exists.");
        (await factory.AccountsWithEmail(email)).Should().Be(0);
    }

    // ---- one user ----

    [Fact]
    public async Task GetUserById_ReturnsTheUserAsAUserDto()
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var target = await factory.CreateUserAsync();

        var response = await admin.GetAsync($"api/User/{target.Id}", Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        var body = await response.Content.ReadAsStringAsync(Ct);
        body.Should().Contain($"\"userId\": \"{target.Id}\"");
        foreach (var field in new[] { "passwordHash", "securityStamp", "concurrencyStamp" })
            body.Should().NotContainEquivalentOf(field);
    }

    [Fact]
    public async Task GetUserById_UnknownId_Returns404()
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);

        var response = await admin.GetAsync($"api/User/{Guid.NewGuid()}", Ct);

        response.StatusCode.Should().Be(HttpStatusCode.NotFound);
    }

    [Fact]
    public async Task GetUserById_LeavesOutTheReadingList()
    {
        // #63: the reading list is the user's private list, so an admin doesn't see it
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var target = await factory.CreateUserAsync();
        var bookId = await factory.AddBookAsync();
        await factory.AddFavoriteAsync(bookId, target.Id);

        var response = await admin.GetAsync($"api/User/{target.Id}", Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        (await ResultOf(response)).GetProperty("readList").GetArrayLength().Should().Be(0);
    }

    // ---- a user's history ----

    [Fact]
    public async Task GetUserHistory_ReturnsOnlyThatUsersHistory_NewestFirst()
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var target = await factory.CreateUserAsync();
        var someoneElse = await factory.CreateUserAsync();
        await factory.WithDbAsync(async db =>
        {
            var book = TestData.Book();
            db.Books.Add(book);
            await db.SaveChangesAsync(Ct);
            db.StatusHistoryItems.AddRange(
                new() { BookId = book.BookId, UserId = target.Id, BookStatus = BookStatusEnum.CheckedOut, Timestamp = DateTime.UtcNow.AddDays(-2), Notes = "older" },
                new() { BookId = book.BookId, UserId = target.Id, BookStatus = BookStatusEnum.Returned, Timestamp = DateTime.UtcNow.AddDays(-1), Notes = "newer" },
                new() { BookId = book.BookId, UserId = someoneElse.Id, BookStatus = BookStatusEnum.CheckedOut, Notes = "not theirs" });
            await db.SaveChangesAsync(Ct);
        });

        var response = await admin.GetAsync($"api/User/history/{target.Id}", Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        NotesOf(await ResultOf(response)).Should().Equal("newer", "older");
    }

    // #50: one timeline of what the user did (history rows under their id) and the borrow requests
    // they sent, paged and filtered by type. Each row: type, timestamp, bookId, bookTitle, status, notes.

    [Fact]
    public async Task GetUserHistory_GivesEachRowsBookAndStatus()
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var target = await factory.CreateUserAsync();
        await AddHistoryAsync(target.Id, "Ingrid's Hobbit", (BookStatusEnum.CheckedOut, "lent"));

        var row = (await ResultOf(await admin.GetAsync($"api/User/history/{target.Id}", Ct))).GetProperty("items")[0];

        row.GetProperty("bookTitle").GetString().Should().Be("Ingrid's Hobbit");
        row.GetProperty("bookId").GetInt32().Should().BePositive();
        row.GetProperty("type").GetString().Should().Be("loans");
        row.GetProperty("status").GetString().Should().Be("CheckedOut");
        row.GetProperty("notes").GetString().Should().Be("lent");
    }

    [Fact]
    public async Task GetUserHistory_HasTheBorrowRequestsTheUserSent_OneRowEach_WithItsCurrentStatus()
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var target = await factory.CreateUserAsync();
        var someoneElse = await factory.CreateUserAsync();
        await AddRequestAsync(target.Id, "Asked for", BorrowRequestStatus.Declined, hoursAgo: 5);
        await AddRequestAsync(someoneElse.Id, "Not theirs", BorrowRequestStatus.Requested, hoursAgo: 1);

        var items = (await ResultOf(await admin.GetAsync($"api/User/history/{target.Id}", Ct))).GetProperty("items");

        items.GetArrayLength().Should().Be(1);
        items[0].GetProperty("type").GetString().Should().Be("requests");
        items[0].GetProperty("status").GetString().Should().Be("Declined");
        items[0].GetProperty("bookTitle").GetString().Should().Be("Asked for");
    }

    [Fact]
    public async Task GetUserHistory_GivesARequestRowItsRequestId_AndOtherRowsNone()
    {
        // #63: the details page cancels a pending request with admin-cancel, which needs its id
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var target = await factory.CreateUserAsync();
        var requestId = await AddRequestAsync(target.Id, "Asked for", BorrowRequestStatus.Requested, hoursAgo: 1);
        await AddHistoryAsync(target.Id, "Lent", (BookStatusEnum.CheckedOut, "lent"));

        var items = (await ResultOf(await admin.GetAsync($"api/User/history/{target.Id}", Ct))).GetProperty("items")
            .EnumerateArray().ToList();

        items.Single(i => i.GetProperty("type").GetString() == "requests")
            .GetProperty("requestId").GetInt32().Should().Be(requestId);
        items.Single(i => i.GetProperty("type").GetString() == "loans")
            .GetProperty("requestId").ValueKind.Should().Be(JsonValueKind.Null);
    }

    [Fact]
    public async Task GetUserHistory_IsPaged_NewestFirst_WithTheTotal()
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var target = await factory.CreateUserAsync();
        await AddHistoryAsync(target.Id, "Any",
            (BookStatusEnum.CheckedOut, "first"), (BookStatusEnum.Returned, "second"), (BookStatusEnum.CheckedOut, "third"));

        var page1 = await ResultOf(await admin.GetAsync($"api/User/history/{target.Id}?pageSize=2", Ct));
        var page2 = await ResultOf(await admin.GetAsync($"api/User/history/{target.Id}?pageSize=2&page=2", Ct));

        NotesOf(page1).Should().Equal("third", "second");
        NotesOf(page2).Should().Equal("first");
        page1.GetProperty("totalCount").GetInt32().Should().Be(3);
        page2.GetProperty("page").GetInt32().Should().Be(2);
    }

    [Fact]
    public async Task GetUserHistory_KeepsPageAndPageSizeInRange()
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var target = await factory.CreateUserAsync();

        var tooBig = await ResultOf(await admin.GetAsync($"api/User/history/{target.Id}?pageSize=500&page=0", Ct));
        var tooSmall = await ResultOf(await admin.GetAsync($"api/User/history/{target.Id}?pageSize=0", Ct));

        tooBig.GetProperty("pageSize").GetInt32().Should().Be(50);
        tooBig.GetProperty("page").GetInt32().Should().Be(1);
        tooSmall.GetProperty("pageSize").GetInt32().Should().Be(1);
    }

    [Theory]
    [InlineData("loans", new[] { "loans Returned", "loans CheckedOut" })]
    [InlineData("reservations", new[] { "reservations Reserved" })]
    [InlineData("requests", new[] { "requests Lent" })]
    [InlineData(null, new[] { "requests Lent", "other Available", "reservations Reserved", "loans Returned", "loans CheckedOut" })]
    public async Task GetUserHistory_FiltersByType_RequestsAndHistoryInOneTimeline(string? type, string[] expected)
    {
        // Loans are lent and returned (and overdue); reservations are Reserved; requests are the borrow
        // requests the user sent. Everything else (adding a book, an admin's edit) only shows without a filter.
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var target = await factory.CreateUserAsync();
        await AddHistoryAsync(target.Id, "Any",
            (BookStatusEnum.CheckedOut, "lent"), (BookStatusEnum.Returned, "returned"),
            (BookStatusEnum.Reserved, "reserved"), (BookStatusEnum.Available, "edited"));
        await AddRequestAsync(target.Id, "Asked for", BorrowRequestStatus.Lent, hoursAgo: 5); // the newest
        var query = type == null ? "" : $"?type={type}";

        var result = await ResultOf(await admin.GetAsync($"api/User/history/{target.Id}{query}", Ct));

        result.GetProperty("items").EnumerateArray()
            .Select(i => $"{i.GetProperty("type").GetString()} {i.GetProperty("status").GetString()}")
            .Should().Equal(expected);
        result.GetProperty("totalCount").GetInt32().Should().Be(expected.Length);
    }

    [Fact]
    public async Task GetUserHistory_UnknownType_Returns400()
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var target = await factory.CreateUserAsync();

        var response = await admin.GetAsync($"api/User/history/{target.Id}?type=favourites", Ct);

        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
    }

    [Fact]
    public async Task GetUserHistory_IsForAdminsOnly()
    {
        var (user, me) = await factory.LoginAsAsync();
        using var anonymous = factory.CreateClient();

        var asAnonymous = await anonymous.GetAsync($"api/User/history/{me.Id}", Ct);
        var asTheUser = await user.GetAsync($"api/User/history/{me.Id}", Ct);

        asAnonymous.StatusCode.Should().Be(HttpStatusCode.Unauthorized);
        asTheUser.StatusCode.Should().Be(HttpStatusCode.Forbidden);
    }

    [Fact]
    public async Task GetUserHistory_UnknownId_Returns404()
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);

        var response = await admin.GetAsync($"api/User/history/{Guid.NewGuid()}", Ct);

        response.StatusCode.Should().Be(HttpStatusCode.NotFound);
    }

    // ---- #50: a user's reviews and ratings, for the user details page (#63) ----

    [Fact]
    public async Task GetUserReviews_ReturnsOnlyThatUsersReviews_WithTheirRatings_NewestFirst()
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var target = await factory.CreateUserAsync();
        var someoneElse = await factory.CreateUserAsync();
        var older = await factory.AddReviewAsync(target.Id, rating: 7);
        var newer = await factory.AddReviewAsync(target.Id);
        await factory.AddReviewAsync(someoneElse.Id, rating: 3);

        var response = await admin.GetAsync($"api/User/{target.Id}/reviews", Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        var reviews = (await ResultOf(response)).EnumerateArray().ToList();
        reviews.Select(r => r.GetProperty("id").GetInt32()).Should().Equal(newer, older);
        reviews[1].GetProperty("ratingItem").GetProperty("rating").GetInt32().Should().Be(7);
        reviews[1].GetProperty("book").GetProperty("title").GetString().Should().Be("Test book");
    }

    [Fact]
    public async Task GetUserReviews_OfAUserWithoutReviews_IsAnEmptyList()
    {
        // Unlike the user's own api/UserActions/reviews (404 when empty): on the details page
        // "no reviews" is an answer, and 404 means the user doesn't exist
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var target = await factory.CreateUserAsync();

        var response = await admin.GetAsync($"api/User/{target.Id}/reviews", Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        (await ResultOf(response)).GetArrayLength().Should().Be(0);
    }

    // #168: friends shares these with reviews; what it returns is checked in FriendsRoutesTests
    [Theory]
    [InlineData("reviews")]
    [InlineData("friends")]
    public async Task GetUserSection_UnknownUser_Returns404(string section)
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.SuperAdmin);

        var response = await admin.GetAsync($"api/User/{Guid.NewGuid()}/{section}", Ct);

        response.StatusCode.Should().Be(HttpStatusCode.NotFound);
    }

    [Theory]
    [InlineData("reviews")]
    [InlineData("friends")]
    public async Task GetUserSection_IsForAdminsOnly(string section)
    {
        var (user, me) = await factory.LoginAsAsync();
        await factory.AddReviewAsync(me.Id);
        using var anonymous = factory.CreateClient();

        var asAnonymous = await anonymous.GetAsync($"api/User/{me.Id}/{section}", Ct);
        var asTheUser = await user.GetAsync($"api/User/{me.Id}/{section}", Ct);

        asAnonymous.StatusCode.Should().Be(HttpStatusCode.Unauthorized);
        asTheUser.StatusCode.Should().Be(HttpStatusCode.Forbidden);
    }

    /// <summary>History rows for the user on one new book, a day apart, the first given oldest.</summary>
    private Task AddHistoryAsync(string userId, string title, params (BookStatusEnum Status, string Notes)[] rows) =>
        factory.WithDbAsync(async db =>
        {
            var book = TestData.Book(title);
            db.Books.Add(book);
            await db.SaveChangesAsync(Ct);
            var start = DateTime.UtcNow.AddDays(-rows.Length);
            db.StatusHistoryItems.AddRange(rows.Select((r, i) => new NyriaNest.Domain.Entities.StatusHistoryItem
            {
                BookId = book.BookId,
                UserId = userId,
                BookStatus = r.Status,
                Notes = r.Notes,
                Timestamp = start.AddDays(i),
            }));
            await db.SaveChangesAsync(Ct);
        });

    /// <summary>A borrow request from the user for a new book of someone else's, sent <paramref name="hoursAgo"/> hours ago.</summary>
    private async Task<int> AddRequestAsync(string borrowerId, string title, BorrowRequestStatus status, int hoursAgo)
    {
        var owner = await factory.CreateUserAsync();
        var bookId = await factory.AddBookAsync(owner.Id, title);
        return await factory.WithDbAsync(async db =>
        {
            var sentAt = DateTime.UtcNow.AddHours(-hoursAgo);
            var request = new NyriaNest.Domain.Entities.BorrowRequest
            {
                BookId = bookId,
                BorrowerId = borrowerId,
                Status = status,
                RequestedAt = sentAt,
                AvailableAt = sentAt,
                AnsweredAt = status == BorrowRequestStatus.Requested ? null : DateTime.UtcNow,
            };
            db.BorrowRequests.Add(request);
            await db.SaveChangesAsync(Ct);
            return request.Id;
        });
    }

    private static IEnumerable<string?> NotesOf(JsonElement page) =>
        page.GetProperty("items").EnumerateArray().Select(h => h.GetProperty("notes").GetString()).ToList();

    private static string NewName() => $"adm-{Guid.NewGuid():N}"[..12];

    /// <summary>Creates an admin; the email is made from the username unless given.</summary>
    private static Task<HttpResponseMessage> CreateAdmin(HttpClient client, string userName, string role, string? email = null) =>
        client.PostAsJsonAsync("api/User/create-admin", new
        {
            userName,
            firstName = "New",
            lastName = "Admin",
            email = email ?? $"{userName}@test.local",
            password = TestAuth.Password,
            role,
        }, Ct);

    private Task<string?> IdOf(string userName) => factory.WithDbAsync(db =>
        db.Users.Where(u => u.UserName == userName).Select(u => u.Id).SingleOrDefaultAsync(Ct));
}
