using AwesomeAssertions;
using Microsoft.EntityFrameworkCore;
using Moq;
using NyriaNest.Api.Tests.TestSupport;
using NyriaNest.Domain.Constants;
using NyriaNest.Domain.Entities;
using NyriaNest.Domain.Enums;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;

namespace NyriaNest.Api.Tests.Api.Books;

/// <summary>
/// #39 part C: PUT api/Book/{bookId}, which the edit book page uses. It always
/// sends every field, so what it sends is what gets saved. The books here are
/// shared-library e-books, except where an owner's e-book changes type.
/// #83 step 6b: which types a book may have depends on the book, not on who changes it.
/// The shared library has e-books only (ADR 0004), also when an admin adds one; an owned book
/// has the types owners can have (physical for now, e-books later), also when an admin edits it.
/// </summary>
public class BookEditTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private const string SharedLibraryMessage = "The shared library has e-books only.";
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    public static TheoryData<BookTypeEnums> NotEbooks => new()
    {
        BookTypeEnums.Paperback, BookTypeEnums.Hardcover, BookTypeEnums.Audiobook, BookTypeEnums.Undefined,
    };

    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    public async Task EmptyDescriptionAndCover_AreSavedAsNull_ClearingTheOldValues(string empty)
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var bookId = await factory.AddBookAsync(setup: b => { b.BookDescription = "Old description"; b.CoverImagePath = "old-cover.jpg"; });

        var response = await admin.PutAsJsonAsync($"api/Book/{bookId}", Body(bookDescription: empty, coverImagePath: empty), Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        var book = await BookAsync(bookId);
        book.BookDescription.Should().BeNull();
        book.CoverImagePath.Should().BeNull();
    }

    [Fact]
    public async Task Genres_ReplaceTheOldOnes_AndLanguage_IsSavedAsSent_IncludingItsDefaultValue()
    {
        // #136: the genres sent are the book's genres afterwards, and the old ones go.
        // 0 is None, and used to be ignored as "not sent": the language still takes it. A genre
        // can't be None (below), and the type can't be 0 either: the shared library has
        // e-books only (#83, see "Which types a book may have" below)
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var bookId = await factory.AddBookAsync(setup: b => { b.Genres = TestData.Genres(GenreEnums.Fiction); b.Language = LanguageEnums.English; });

        var response = await admin.PutAsJsonAsync($"api/Book/{bookId}",
            Body(genres: [GenreEnums.Children, GenreEnums.Fantasy], language: default(LanguageEnums)), Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        (await factory.GenresOfAsync(bookId)).Should().BeEquivalentTo(new[] { GenreEnums.Children, GenreEnums.Fantasy });
        (await BookAsync(bookId)).Language.Should().Be(default(LanguageEnums));
    }

    // ---- How many genres a book may have (#136): 1 to 4 real ones, each once ----

    /// <summary>No genre, five, None, and the same genre twice.</summary>
    public static TheoryData<GenreEnums[]> InvalidGenres => new()
    {
        Array.Empty<GenreEnums>(),
        new[] { GenreEnums.Fantasy, GenreEnums.Children, GenreEnums.Romance, GenreEnums.Horror, GenreEnums.Thriller },
        new[] { GenreEnums.None },
        new[] { GenreEnums.Fantasy, GenreEnums.Fantasy },
    };

    [Theory]
    [MemberData(nameof(InvalidGenres))]
    public async Task Edit_WithInvalidGenres_Returns400_AndKeepsTheBook(GenreEnums[] genres)
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var bookId = await factory.AddBookAsync(setup: b => { b.Title = "Original"; b.Genres = TestData.Genres(GenreEnums.Fiction); });

        var response = await admin.PutAsJsonAsync($"api/Book/{bookId}", Body(title: "Changed", genres: genres), Ct);

        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await factory.GenresOfAsync(bookId)).Should().Equal(GenreEnums.Fiction);
        (await BookAsync(bookId)).Title.Should().Be("Original");
    }

    [Theory]
    [InlineData(1)]
    [InlineData(4)]
    public async Task Edit_WithOneToFourGenres_SavesThem(int count)
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var bookId = await factory.AddBookAsync();
        GenreEnums[] genres = [GenreEnums.Fantasy, GenreEnums.Children, GenreEnums.Romance, GenreEnums.Horror];

        var response = await admin.PutAsJsonAsync($"api/Book/{bookId}", Body(genres: genres[..count]), Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        (await factory.GenresOfAsync(bookId)).Should().BeEquivalentTo(genres[..count]);
    }

    // A shared-library book stays an e-book, so a type change that drops the EPUB happens on
    // an owner's e-book. Owners can't add e-books yet (#83), so the tests set one up directly.

    [Fact]
    public async Task ChangingAnEbookToAnotherType_DropsItsEpub_AndDeletesTheFile()
    {
        var (owner, me) = await factory.LoginAsAsync();
        var key = $"{Guid.NewGuid():N}/file.epub";
        var bookId = await AddEbookWithEpubAsync(key, ownerId: me.Id);

        var response = await owner.PutAsJsonAsync($"api/my/books/{bookId}", Body(bookType: BookTypeEnums.Paperback), Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        var book = await BookAsync(bookId);
        book.EpubFileKey.Should().BeNull();
        book.EpubFileName.Should().BeNull();
        book.EpubFileSize.Should().BeNull();
        factory.FileStorage.Verify(s => s.DeleteAsync(key, It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task IfDeletingTheDroppedFileFails_TheUpdateStillSucceeds()
    {
        // The book no longer points at the file, so a leftover file is harmless (it's logged)
        var (owner, me) = await factory.LoginAsAsync();
        var key = $"{Guid.NewGuid():N}/broken.epub";
        factory.FileStorage
            .Setup(s => s.DeleteAsync(key, It.IsAny<CancellationToken>()))
            .ThrowsAsync(new IOException("Disk said no"));
        var bookId = await AddEbookWithEpubAsync(key, ownerId: me.Id);

        var response = await owner.PutAsJsonAsync($"api/my/books/{bookId}", Body(bookType: BookTypeEnums.Hardcover), Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        var book = await BookAsync(bookId);
        book.BookType.Should().Be(BookTypeEnums.Hardcover);
        book.EpubFileKey.Should().BeNull();
    }

    [Fact]
    public async Task EditingAnEbook_WithoutChangingItsType_KeepsItsEpub()
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var key = $"{Guid.NewGuid():N}/kept.epub";
        var bookId = await AddEbookWithEpubAsync(key);

        var response = await admin.PutAsJsonAsync($"api/Book/{bookId}", Body(title: "New title", bookType: BookTypeEnums.EBook), Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        var book = await BookAsync(bookId);
        book.Title.Should().Be("New title");
        book.EpubFileKey.Should().Be(key);
        factory.FileStorage.Verify(s => s.DeleteAsync(key, It.IsAny<CancellationToken>()), Times.Never);
    }

    [Fact]
    public async Task EditingABookWithAReservation_Works()
    {
        // Not in #39's list: the endpoint returned the Book entity, and deleting a
        // book with reservations crashed on exactly that (object cycle)
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var reader = await factory.CreateUserAsync();
        var bookId = await factory.AddBookAsync(setup: b => b.BookStatus = BookStatusEnum.Reserved);
        await factory.WithDbAsync(async db =>
        {
            db.ReservationItems.Add(new() { BookId = bookId, UserId = reader.Id, ReservationDate = DateTime.UtcNow });
            await db.SaveChangesAsync(Ct);
        });

        var response = await admin.PutAsJsonAsync($"api/Book/{bookId}", Body(title: "Renamed"), Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        (await BookAsync(bookId)).Title.Should().Be("Renamed");
    }

    // #83 step 8a: the edit page needs to know whose book it is (a reason is asked for
    // someone else's book). No owner = the shared library.
    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task GetForEdit_ShowsTheOwner_OrNoneForASharedBook(bool owned)
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var owner = owned ? await factory.CreateUserAsync() : null;
        var bookId = await factory.AddBookAsync(setup: b => b.OwnerId = owner?.Id);

        var response = await admin.GetAsync($"api/Book/{bookId}", Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        var result = (await response.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("result");
        result.GetProperty("ownerId").GetString().Should().Be(owner?.Id);
        result.GetProperty("ownerName").GetString().Should().Be(owner?.UserName);
    }

    // ---- Which types a book may have ----

    [Theory]
    [MemberData(nameof(NotEbooks))]
    public async Task AdminAdd_AnythingButAnEbook_Returns400_AndAddsNothing(BookTypeEnums type)
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var title = $"Not an e-book {Guid.NewGuid():N}";

        var response = await admin.PostAsJsonAsync("api/Book", Body(title: title, bookType: type), Ct);

        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await response.Content.ReadAsStringAsync(Ct)).Should().Contain(SharedLibraryMessage);
        (await factory.WithDbAsync(db => db.Books.AnyAsync(b => b.Title == title, Ct))).Should().BeFalse();
    }

    [Theory]
    [MemberData(nameof(NotEbooks))]
    public async Task AdminEdit_ASharedBook_ToAnythingButAnEbook_Returns400_AndChangesNothing(BookTypeEnums type)
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var bookId = await factory.AddBookAsync(setup: b => b.Title = "Original");

        var response = await admin.PutAsJsonAsync($"api/Book/{bookId}", Body(title: "Changed", bookType: type), Ct);

        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await response.Content.ReadAsStringAsync(Ct)).Should().Contain(SharedLibraryMessage);
        var book = await BookAsync(bookId);
        book.BookType.Should().Be(BookTypeEnums.EBook);
        book.Title.Should().Be("Original");
    }

    [Theory]
    [InlineData(BookTypeEnums.Audiobook)]
    [InlineData(BookTypeEnums.Undefined)]
    public async Task AdminEdit_SomeoneElsesBook_ToATypeOwnersCantHave_Returns400_AndChangesNothing(BookTypeEnums type)
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var owner = await factory.CreateUserAsync();
        var bookId = await factory.AddBookAsync(setup: b => { b.Title = "Original"; b.OwnerId = owner.Id; b.BookType = BookTypeEnums.Paperback; });

        var response = await admin.PutAsJsonAsync($"api/Book/{bookId}",
            Body(title: "Changed", bookType: type, reason: "Wrong or missing details"), Ct);

        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        var book = await BookAsync(bookId);
        book.BookType.Should().Be(BookTypeEnums.Paperback);
        book.Title.Should().Be("Original");
        (await factory.WithDbAsync(db => db.StatusHistoryItems.AnyAsync(h => h.BookId == bookId, Ct))).Should().BeFalse();
    }

    // ---- Helpers ----

    /// <summary>What the edit page sends: every field, and a reason for someone else's book.</summary>
    private static object Body(
        string title = "Test book",
        string? bookDescription = "A description",
        string? coverImagePath = "cover.jpg",
        GenreEnums[]? genres = null,
        LanguageEnums language = LanguageEnums.English,
        BookTypeEnums bookType = BookTypeEnums.EBook,
        string? reason = null) => new
    {
        title,
        author = "Test Author",
        bookDescription,
        publicationYear = 2020,
        coverImagePath,
        genres = genres ?? new[] { GenreEnums.Fiction },
        bookType,
        language,
        reason,
    };

    private Task<int> AddEbookWithEpubAsync(string key, string? ownerId = null) => factory.AddBookAsync(setup: b =>
    {
        b.OwnerId = ownerId;
        b.EpubFileKey = key;
        b.EpubFileName = "file.epub";
        b.EpubFileSize = 1234;
    });

    private Task<Book> BookAsync(int bookId) => factory.WithDbAsync(db =>
        db.Books.AsNoTracking().SingleAsync(b => b.BookId == bookId, Ct));
}
