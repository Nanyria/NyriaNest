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
/// #83 step 3b: admins editing and deleting books that belong to someone, through api/Book.
/// The rule goes by actor, not role: whenever the actor isn't the owner, a reason is required
/// and recorded in the book's history. An admin delete tells the owner, with the reason
/// (the history goes with the book). Shared-library books work as before: no reason, no history.
/// </summary>
public class AdminOwnedBookTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    // ---- Edit ----

    [Theory]
    [InlineData(null)]
    [InlineData("   ")]
    public async Task AdminEdit_SomeoneElsesBook_WithoutAReason_Returns400_AndChangesNothing(string? reason)
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var owner = await factory.CreateUserAsync();
        var bookId = await factory.AddBookAsync(owner.Id, title: "Original title");

        var response = await admin.PutAsJsonAsync($"api/Book/{bookId}", EditBody("Changed", reason), Ct);

        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await BookAsync(bookId)).Title.Should().Be("Original title");
        (await factory.HistoryOf(bookId)).Should().BeEmpty();
    }

    [Fact]
    public async Task AdminEdit_SomeoneElsesBook_WithAReason_Saves_RecordsItInTheHistory_AndTellsTheOwnerWhy()
    {
        var (admin, adminUser) = await factory.LoginAsAsync(Roles.Admin);
        var owner = await factory.CreateUserAsync();
        var bookId = await factory.AddBookAsync(owner.Id, title: "Original title");

        var response = await admin.PutAsJsonAsync($"api/Book/{bookId}", EditBody("Fixed title", "Wrong or missing details"), Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        var book = await BookAsync(bookId);
        book.Title.Should().Be("Fixed title");
        book.OwnerId.Should().Be(owner.Id);
        var history = await factory.HistoryOf(bookId);
        history.Should().ContainSingle();
        history[0].UserId.Should().Be(adminUser.Id);
        history[0].BookStatus.Should().Be(BookStatusEnum.Available); // the book's current status
        history[0].Notes.Should().Be("Edited by an admin: Wrong or missing details");

        // #93: the owner hears what an admin did in their library, and why
        var ownerNotification = (await factory.NotificationsOf(owner.Id)).Should().ContainSingle().Subject;
        ownerNotification.Type.Should().Be(NotificationType.BookEditedByAdmin);
        ownerNotification.Message.Should().Be("An admin edited your book \"Fixed title\". Reason: Wrong or missing details");
        ownerNotification.BookId.Should().Be(bookId);
    }

    [Fact]
    public async Task AdminEdit_ASharedLibraryBook_NeedsNoReason_RecordsNothing_AndTellsNoOne()
    {
        var (admin, adminUser) = await factory.LoginAsAsync(Roles.Admin);
        var bookId = await factory.AddBookAsync(title: "Shared book");

        var response = await admin.PutAsJsonAsync($"api/Book/{bookId}", EditBody("Renamed shared book", reason: null, BookTypeEnums.EBook), Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        (await BookAsync(bookId)).Title.Should().Be("Renamed shared book");
        (await factory.HistoryOf(bookId)).Should().BeEmpty();
        (await factory.NotificationsOf(adminUser.Id)).Should().BeEmpty();
    }

    [Fact]
    public async Task AdminEdit_TheirOwnBook_NeedsNoReason_RecordsNothing_AndTellsNoOne()
    {
        // By actor, not role: an admin who owns the book is just its owner
        var (admin, adminUser) = await factory.LoginAsAsync(Roles.Admin);
        var bookId = await factory.AddBookAsync(adminUser.Id, title: "The admin's own book");

        var response = await admin.PutAsJsonAsync($"api/Book/{bookId}", EditBody("Renamed", reason: null), Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        (await factory.HistoryOf(bookId)).Should().BeEmpty();
        (await factory.NotificationsOf(adminUser.Id)).Should().BeEmpty();
    }

    // ---- Delete ----

    [Theory]
    [InlineData(null)]
    [InlineData("   ")]
    public async Task AdminDelete_SomeoneElsesBook_WithoutAReason_Returns400_KeepsIt_AndTellsNoOne(string? reason)
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var owner = await factory.CreateUserAsync();
        var bookId = await factory.AddBookAsync(owner.Id, title: "Kept");

        var response = await DeleteAsync(admin, bookId, new { reason });

        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await BookExistsAsync(bookId)).Should().BeTrue();
        (await factory.MessagesOf(owner.Id)).Should().BeEmpty();
    }

    // ---- Helpers ----

    /// <summary>What the admin edit page sends: every field, plus the reason.</summary>
    private static object EditBody(string title, string? reason, BookTypeEnums bookType = BookTypeEnums.Paperback) => new
    {
        title,
        author = "Test Author",
        bookDescription = "A description",
        publicationYear = 2020,
        coverImagePath = (string?)null,
        genres = new[] { GenreEnums.Fiction },
        bookType,
        language = LanguageEnums.English,
        reason,
    };

    private Task<HttpResponseMessage> DeleteAsync(HttpClient client, int bookId, object body)
    {
        var request = new HttpRequestMessage(HttpMethod.Delete, $"api/Book/{bookId}")
        {
            Content = JsonContent.Create(body),
        };
        return client.SendAsync(request, Ct);
    }

    private Task<Book> BookAsync(int bookId) => factory.WithDbAsync(db =>
        db.Books.AsNoTracking().SingleAsync(b => b.BookId == bookId, Ct));

    private Task<bool> BookExistsAsync(int bookId) => factory.WithDbAsync(db =>
        db.Books.AnyAsync(b => b.BookId == bookId, Ct));
}
