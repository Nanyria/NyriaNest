using AwesomeAssertions;
using Microsoft.EntityFrameworkCore;
using NyriaNest.Api.Tests.TestSupport;
using NyriaNest.Domain.Constants;
using NyriaNest.Domain.Entities;
using NyriaNest.Domain.Enums;
using System.Net;
using System.Net.Http.Json;
using static NyriaNest.Api.Tests.TestSupport.ApiResponses;

namespace NyriaNest.Api.Tests.Api.Books;

/// <summary>
/// #76: the AdminBooksController endpoints that returned the Book entity. For a book with
/// reservations that looped (reservation → book → reservations …) and ended in a 500.
/// - GET api/Book/{id} returns an EditBookDto: what the edit page reads, nothing more.
/// - Set / clear admin status return true.
/// - Add book returns the new book's id (add e-book: EpubUploadTests).
/// </summary>
public class BookResponsesTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private static readonly string[] EditBookFields =
    [
        "bookId", "title", "author", "bookDescription", "publicationYear", "coverImagePath",
        "genres", "bookType", "language", "hasEpub", "epubFileName", "epubFileSize",
        // #83: whose book it is, so the page knows when to ask an admin for a reason
        "ownerId", "ownerName",
    ];

    // ---- GET api/Book/{id}: what the edit page loads ----

    [Fact]
    public async Task GetBook_ReturnsExactlyWhatTheEditPageReads()
    {
        // A reserved, reviewed book used to loop (reservation → book → …) and fail with a 500.
        // No loans, reservations or reviews: the edit page doesn't use them
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var bookId = await ReservedAndReviewedBookAsync();

        var response = await admin.GetAsync($"api/Book/{bookId}", Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        var result = await ResultOf(response);
        result.EnumerateObject().Select(p => p.Name).Should().BeEquivalentTo(EditBookFields);
    }

    [Fact]
    public async Task GetBook_HasTheBooksValues_IncludingItsEpub()
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var bookId = await factory.AddBookAsync(setup: b =>
        {
            b.Title = "Edit me";
            b.BookDescription = "About the book";
            b.BookType = BookTypeEnums.EBook;
            b.EpubFileKey = $"{Guid.NewGuid():N}/edit-me.epub";
            b.EpubFileName = "edit-me.epub";
            b.EpubFileSize = 4321;
            b.Genres = TestData.Genres(GenreEnums.Fantasy, GenreEnums.Children);
        });

        var result = await ResultOf(await admin.GetAsync($"api/Book/{bookId}", Ct));

        result.GetProperty("bookId").GetInt32().Should().Be(bookId);
        result.GetProperty("title").GetString().Should().Be("Edit me");
        result.GetProperty("bookDescription").GetString().Should().Be("About the book");
        result.GetProperty("genres").EnumerateArray().Select(g => (GenreEnums)g.GetInt32())
            .Should().BeEquivalentTo(new[] { GenreEnums.Fantasy, GenreEnums.Children });
        result.GetProperty("bookType").GetInt32().Should().Be((int)BookTypeEnums.EBook);
        result.GetProperty("hasEpub").GetBoolean().Should().BeTrue();
        result.GetProperty("epubFileName").GetString().Should().Be("edit-me.epub");
        result.GetProperty("epubFileSize").GetInt64().Should().Be(4321);
    }

    // ---- Admin status: mark as lost / removed, and restore ----

    [Fact]
    public async Task SetAdminStatus_OnAReservedBook_Works_AndReturnsTrue()
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var bookId = await ReservedAndReviewedBookAsync();

        var response = await admin.PutAsJsonAsync($"api/Book/{bookId}/admin-status",
            new { status = BookStatusEnum.Removed, notes = "Copyright question" }, Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        (await ResultOf(response)).GetBoolean().Should().BeTrue();
        (await factory.BookStatusOf(bookId)).Should().Be(BookStatusEnum.Removed);
    }

    [Fact]
    public async Task ClearAdminStatus_OnAReservedBook_Works_AndReturnsTrue()
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var bookId = await ReservedAndReviewedBookAsync(b => { b.AdminStatus = BookStatusEnum.Removed; b.BookStatus = BookStatusEnum.Removed; });

        var response = await admin.DeleteAsync($"api/Book/{bookId}/admin-status", Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        (await ResultOf(response)).GetBoolean().Should().BeTrue();
        (await factory.BookStatusOf(bookId)).Should().Be(BookStatusEnum.Reserved, "the queue is still there");
    }

    // ---- Adding a book: returns its id ----

    [Fact]
    public async Task AddBook_ReturnsTheNewBooksId()
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var title = $"New book {Guid.NewGuid():N}";

        var response = await admin.PostAsJsonAsync("api/Book", new
        {
            title,
            author = "Test Author",
            publicationYear = 2020,
            genres = new[] { GenreEnums.Fiction },
            bookType = BookTypeEnums.EBook, // the shared library has e-books only (#83)
            language = LanguageEnums.English,
        }, Ct);

        response.IsSuccessStatusCode.Should().BeTrue(await response.Content.ReadAsStringAsync(Ct));
        var id = (await ResultOf(response)).GetInt32();
        (await factory.WithDbAsync(db => db.Books.Where(b => b.BookId == id).Select(b => b.Title).SingleAsync(Ct))).Should().Be(title);
    }

    // ---- Helpers ----

    /// <summary>A book with one reservation and one review: the case that looped.</summary>
    private async Task<int> ReservedAndReviewedBookAsync(Action<Book>? setup = null)
    {
        var reader = await factory.CreateUserAsync();
        var bookId = await factory.AddBookAsync(setup: b => { b.BookStatus = BookStatusEnum.Reserved; setup?.Invoke(b); });
        await factory.WithDbAsync(async db =>
        {
            db.ReservationItems.Add(new() { BookId = bookId, UserId = reader.Id, ReservationDate = DateTime.UtcNow });
            db.ReviewItems.Add(new() { BookId = bookId, UserId = reader.Id, ReviewHeader = "Good", ReviewText = "Liked it" });
            await db.SaveChangesAsync(Ct);
        });
        return bookId;
    }
}
