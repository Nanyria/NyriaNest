using AwesomeAssertions;
using Microsoft.EntityFrameworkCore;
using Microsoft.AspNetCore.Hosting;
using Moq;
using NyriaNest.Api.Tests.TestSupport;
using NyriaNest.Domain.Constants;
using NyriaNest.Domain.Enums;
using System.Net;
using System.Net.Http.Json;
using System.Text;
using static NyriaNest.Api.Tests.TestSupport.ApiResponses;

namespace NyriaNest.Api.Tests.Api.Books;

/// <summary>
/// Pins down how EPUB uploads behave today (POST api/Book/{id}/epub and
/// POST api/Book/ebook), so #47 can move the upload code without changing it.
/// #87: owners upload to their own e-books, admins to the shared library's. A user's files
/// together stay under Ebooks:StorageLimitMb, each under Ebooks:MaxFileSizeMb.
/// </summary>
public class EpubUploadTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    // ---- POST api/Book/{bookId}/epub ----

    [Fact]
    public async Task Upload_ValidEpub_SavesTheWholeFile_AndItsName()
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var bookId = await factory.AddBookAsync(type: BookTypeEnums.EBook);
        var epub = ValidEpub();
        byte[]? saved = null;
        factory.FileStorage
            .Setup(s => s.SaveAsync(It.IsAny<Stream>(), It.Is<string>(k => k.StartsWith($"{bookId}/")), It.IsAny<CancellationToken>()))
            .Callback((Stream content, string _, CancellationToken _) => saved = TestFiles.ReadAll(content))
            .ReturnsAsync((Stream _, string key, CancellationToken _) => key);

        var response = await admin.PostAsync($"api/Book/{bookId}/epub", TestFiles.Form(epub, "My Book.epub", TestFiles.EpubContentType), Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        saved.Should().Equal(epub, "the file is read again after validation, from the start");
        var book = await factory.WithDbAsync(db => db.Books.SingleAsync(b => b.BookId == bookId, Ct));
        book.EpubFileKey.Should().StartWith($"{bookId}/").And.EndWith(".epub");
        book.EpubFileName.Should().Be("My Book.epub");
        book.EpubFileSize.Should().Be(epub.Length);
    }

    [Fact]
    public async Task Upload_Replacing_DeletesTheOldFile()
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var bookId = await factory.AddBookAsync(type: BookTypeEnums.EBook);
        await admin.PostAsync($"api/Book/{bookId}/epub", TestFiles.Form(ValidEpub(), "first.epub", TestFiles.EpubContentType), Ct);
        var firstKey = await factory.WithDbAsync(db =>
            db.Books.Where(b => b.BookId == bookId).Select(b => b.EpubFileKey).SingleAsync(Ct));

        var response = await admin.PostAsync($"api/Book/{bookId}/epub", TestFiles.Form(ValidEpub(), "second.epub", TestFiles.EpubContentType), Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        factory.FileStorage.Verify(s => s.DeleteAsync(firstKey!, It.IsAny<CancellationToken>()), Times.Once);
        // #23: the book now points at the new file, not the deleted one
        var secondKey = await factory.WithDbAsync(db =>
            db.Books.Where(b => b.BookId == bookId).Select(b => b.EpubFileKey).SingleAsync(Ct));
        secondKey.Should().NotBeNullOrEmpty().And.NotBe(firstKey, "the old file is gone");
    }

    [Theory]
    [InlineData("book.pdf", true, "Only .epub files are allowed.")]
    [InlineData("renamed.epub", false, "The file is not a valid EPUB.")]
    public async Task Upload_InvalidFile_Returns400_AndSavesNothing(string fileName, bool validContent, string message)
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var bookId = await factory.AddBookAsync(type: BookTypeEnums.EBook);
        var content = validContent ? ValidEpub() : Encoding.UTF8.GetBytes("just some text, not a zip file at all, long enough to read");

        var response = await admin.PostAsync($"api/Book/{bookId}/epub", TestFiles.Form(content, fileName, TestFiles.EpubContentType), Ct);

        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await response.Content.ReadAsStringAsync(Ct)).Should().Contain(message);
        AssertNothingSavedFor(bookId);
    }

    [Fact]
    public async Task Upload_EmptyFile_Returns400()
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var bookId = await factory.AddBookAsync(type: BookTypeEnums.EBook);

        var response = await admin.PostAsync($"api/Book/{bookId}/epub", TestFiles.Form([], "empty.epub", TestFiles.EpubContentType), Ct);

        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        AssertNothingSavedFor(bookId);
    }

    [Fact]
    public async Task Upload_ToAPaperback_Returns400()
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var bookId = await factory.AddBookAsync(type: BookTypeEnums.Paperback);

        var response = await admin.PostAsync($"api/Book/{bookId}/epub", TestFiles.Form(ValidEpub(), "book.epub", TestFiles.EpubContentType), Ct);

        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await response.Content.ReadAsStringAsync(Ct)).Should().Contain("Only e-books can have an EPUB file.");
        AssertNothingSavedFor(bookId);
    }

    [Fact]
    public async Task Upload_ByTheOwner_ToTheirOwnEbook_SavesTheFile()
    {
        var (client, me) = await factory.LoginAsAsync();
        var bookId = await factory.AddBookAsync(me.Id, type: BookTypeEnums.EBook);
        var epub = ValidEpub();

        var response = await client.PostAsync($"api/Book/{bookId}/epub", TestFiles.Form(epub, "mine.epub", TestFiles.EpubContentType), Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        var book = await factory.WithDbAsync(db => db.Books.SingleAsync(b => b.BookId == bookId, Ct));
        book.EpubFileName.Should().Be("mine.epub");
        book.EpubFileSize.Should().Be(epub.Length);
    }

    [Fact]
    public async Task Upload_ToSomeoneElsesEbook_Returns404_AndSavesNothing()
    {
        // Someone else's book looks missing, as in api/my/books
        var (client, _) = await factory.LoginAsAsync();
        var owner = await factory.CreateUserAsync();
        var bookId = await factory.AddBookAsync(owner.Id, type: BookTypeEnums.EBook);

        var response = await client.PostAsync($"api/Book/{bookId}/epub", TestFiles.Form(ValidEpub(), "book.epub", TestFiles.EpubContentType), Ct);

        response.StatusCode.Should().Be(HttpStatusCode.NotFound);
        AssertNothingSavedFor(bookId);
    }

    [Fact]
    public async Task Upload_ByAUser_ToASharedLibraryEbook_Returns403_AndSavesNothing()
    {
        var (client, _) = await factory.LoginAsAsync();
        var bookId = await factory.AddBookAsync(type: BookTypeEnums.EBook);

        var response = await client.PostAsync($"api/Book/{bookId}/epub", TestFiles.Form(ValidEpub(), "book.epub", TestFiles.EpubContentType), Ct);

        response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
        AssertNothingSavedFor(bookId);
    }

    [Fact]
    public async Task Upload_ByAnAdmin_ToAMembersEbook_Returns403_AndSavesNothing()
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var owner = await factory.CreateUserAsync();
        var bookId = await factory.AddBookAsync(owner.Id, type: BookTypeEnums.EBook);

        var response = await admin.PostAsync($"api/Book/{bookId}/epub", TestFiles.Form(ValidEpub(), "book.epub", TestFiles.EpubContentType), Ct);

        response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
        AssertNothingSavedFor(bookId);
    }

    [Fact]
    public async Task Upload_OverMyStorageLimit_Returns400_AndSavesNothing()
    {
        // 200 MB by default (appsettings.json); what I already have leaves 10 bytes
        var (client, me) = await factory.LoginAsAsync();
        await factory.AddBookAsync(me.Id, type: BookTypeEnums.EBook, setup: b => WithFile(b, StorageLimit - 10));
        var bookId = await factory.AddBookAsync(me.Id, type: BookTypeEnums.EBook);

        var response = await client.PostAsync($"api/Book/{bookId}/epub", TestFiles.Form(ValidEpub(), "book.epub", TestFiles.EpubContentType), Ct);

        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await response.Content.ReadAsStringAsync(Ct)).Should().Contain("200 MB");
        AssertNothingSavedFor(bookId);
    }

    [Fact]
    public async Task Upload_Replacing_DoesntCountTheOldFileTowardsMyStorage()
    {
        var (client, me) = await factory.LoginAsAsync();
        var bookId = await factory.AddBookAsync(me.Id, type: BookTypeEnums.EBook, setup: b => WithFile(b, StorageLimit - 10));

        var response = await client.PostAsync($"api/Book/{bookId}/epub", TestFiles.Form(ValidEpub(), "smaller.epub", TestFiles.EpubContentType), Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
    }

    [Fact]
    public async Task Upload_OverTheFileLimit_Returns400_AndSavesNothing()
    {
        // The limit is configurable; 1 MB here, so the test needn't send 100 MB
        using var server = factory.WithWebHostBuilder(b => b.UseSetting("Ebooks:MaxFileSizeMb", "1"));
        var (loggedIn, me) = await factory.LoginAsAsync();
        using var client = server.CreateClient();
        client.DefaultRequestHeaders.Authorization = loggedIn.DefaultRequestHeaders.Authorization;
        var bookId = await factory.AddBookAsync(me.Id, type: BookTypeEnums.EBook);
        byte[] tooBig = [.. ValidEpub(), .. new byte[1024 * 1024]];

        var response = await client.PostAsync($"api/Book/{bookId}/epub", TestFiles.Form(tooBig, "big.epub", TestFiles.EpubContentType), Ct);

        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await response.Content.ReadAsStringAsync(Ct)).Should().Contain("larger than 1 MB");
        AssertNothingSavedFor(bookId);
    }

    // ---- GET api/my/books/storage ----

    [Fact]
    public async Task Storage_IsTheSumOfMyEpubFiles_AndTheLimit()
    {
        // Only my own files count, not shared-library ones or other users'
        var (client, me) = await factory.LoginAsAsync();
        var someoneElse = await factory.CreateUserAsync();
        await factory.AddBookAsync(me.Id, type: BookTypeEnums.EBook, setup: b => WithFile(b, 1000));
        await factory.AddBookAsync(me.Id, type: BookTypeEnums.EBook, setup: b => WithFile(b, 234));
        await factory.AddBookAsync(me.Id, type: BookTypeEnums.EBook); // no file yet
        await factory.AddBookAsync(someoneElse.Id, type: BookTypeEnums.EBook, setup: b => WithFile(b, 5000));
        await factory.AddBookAsync(type: BookTypeEnums.EBook, setup: b => WithFile(b, 7000));

        var response = await client.GetAsync("api/my/books/storage", Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        var storage = await ResultOf(response);
        storage.GetProperty("usedBytes").GetInt64().Should().Be(1234);
        storage.GetProperty("limitBytes").GetInt64().Should().Be(StorageLimit);
    }

    // ---- POST api/Book/ebook (book and file in one request) ----

    [Fact]
    public async Task AddEbook_WithValidEpub_CreatesTheEbookWithItsFile()
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var title = $"E-book {Guid.NewGuid():N}";

        var response = await admin.PostAsync("api/Book/ebook", EbookForm(title, ValidEpub(), "new.epub"), Ct);

        response.IsSuccessStatusCode.Should().BeTrue(await response.Content.ReadAsStringAsync(Ct));
        var book = await factory.WithDbAsync(db => db.Books.SingleAsync(b => b.Title == title, Ct));
        (await ResultOf(response)).GetInt32().Should().Be(book.BookId, "the response is the new book's id");
        book.BookType.Should().Be(BookTypeEnums.EBook);
        book.EpubFileName.Should().Be("new.epub");
        book.EpubFileKey.Should().StartWith($"{book.BookId}/");
    }

    [Fact]
    public async Task AddEbook_WithInvalidFile_CreatesNoBook()
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var title = $"E-book {Guid.NewGuid():N}";

        var response = await admin.PostAsync("api/Book/ebook", EbookForm(title, ValidEpub(), "new.pdf"), Ct);

        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await factory.WithDbAsync(db => db.Books.AnyAsync(b => b.Title == title, Ct))).Should().BeFalse();
    }

    // ---- Helpers ----

    private const long StorageLimit = 200L * 1024 * 1024;

    private static void WithFile(NyriaNest.Domain.Entities.Book book, long size)
    {
        book.EpubFileKey = $"{Guid.NewGuid():N}/book.epub";
        book.EpubFileName = "book.epub";
        book.EpubFileSize = size;
    }

    /// <summary>
    /// The start of a real EPUB: a ZIP local file header for an uncompressed
    /// "mimetype" entry containing "application/epub+zip", then some bytes.
    /// That's what the API checks.
    /// </summary>
    private static byte[] ValidEpub()
    {
        var name = Encoding.ASCII.GetBytes("mimetype");
        var mime = Encoding.ASCII.GetBytes("application/epub+zip");
        var header = new byte[30];
        header[0] = 0x50; header[1] = 0x4B; header[2] = 0x03; header[3] = 0x04; // "PK\3\4"
        BitConverter.GetBytes((uint)mime.Length).CopyTo(header, 18); // compressed size
        BitConverter.GetBytes((uint)mime.Length).CopyTo(header, 22); // uncompressed size
        BitConverter.GetBytes((ushort)name.Length).CopyTo(header, 26);
        return [.. header, .. name, .. mime, .. Encoding.ASCII.GetBytes("…rest of the book…")];
    }

    private static MultipartFormDataContent EbookForm(string title, byte[] content, string fileName)
    {
        var form = TestFiles.Form(content, fileName, TestFiles.EpubContentType);
        form.Add(new StringContent(title), "title");
        form.Add(new StringContent("Test Author"), "author");
        form.Add(new StringContent("2020"), "publicationYear");
        form.Add(new StringContent(((int)GenreEnums.Fiction).ToString()), "genres");
        form.Add(new StringContent(((int)LanguageEnums.English).ToString()), "language");
        return form;
    }

    private void AssertNothingSavedFor(int bookId) =>
        factory.FileStorage.Verify(
            s => s.SaveAsync(It.IsAny<Stream>(), It.Is<string>(k => k.StartsWith($"{bookId}/")), It.IsAny<CancellationToken>()),
            Times.Never);
}
