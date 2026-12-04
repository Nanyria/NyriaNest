using AwesomeAssertions;
using Microsoft.EntityFrameworkCore;
using Moq;
using NyriaNest.Api.Tests.TestSupport;
using NyriaNest.Domain.Constants;
using NyriaNest.Domain.Entities;
using NyriaNest.Domain.Enums;
using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;

namespace NyriaNest.Api.Tests.Controllers.Books;

/// <summary>
/// #37: a book's cover can be an uploaded image. An owner uploads to their own book
/// (PUT api/my/books/{id}/cover), an admin to any book (PUT api/Book/{id}/cover).
/// The file is stored under "covers/{bookId}/" as uploaded; its key stays on the book
/// (CoverImageKey) and never reaches the browser. The cover URL goes by book,
/// GET api/Library/{bookId}/cover?v=…, public. A cover is a pasted URL or an upload, never both,
/// and only the book's own key is ever deleted, whatever URL is saved.
/// </summary>
public class CoverImageTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private const int MaxSize = 2 * 1024 * 1024;
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    // The first bytes that identify each type, padded with zeros
    private static byte[] Png(int size = 200) => Pad([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A], size);
    private static byte[] Jpeg(int size = 200) => Pad([0xFF, 0xD8, 0xFF, 0xE0], size);
    private static byte[] Webp(int size = 200) => Pad([.. "RIFF"u8, 0, 0, 0, 0, .. "WEBP"u8], size);

    private static string MyCoverUrl(int bookId) => $"api/my/books/{bookId}/cover";
    private static string AdminCoverUrl(int bookId) => $"api/Book/{bookId}/cover";

    // The URL saved as the cover: by book, with a version that changes on every upload
    private static string CoverUrlPattern(int bookId) => $"^api/Library/{bookId}/cover\\?v=[0-9a-f]{{32}}$";
    private static string KeyPattern(int bookId, string type = "(png|jpg|webp)") => $"^covers/{bookId}/[0-9a-f]{{32}}\\.{type}$";

    // ---- Upload: who may ----

    [Fact]
    public async Task Upload_WithoutToken_Returns401()
    {
        var owner = await factory.CreateUserAsync();
        var bookId = await AddBookAsync(owner.Id);
        using var client = factory.CreateClient();

        var response = await client.PutAsync(MyCoverUrl(bookId), TestFiles.Form(Png(), "cover.png"), Ct);

        response.StatusCode.Should().Be(HttpStatusCode.Unauthorized);
    }

    [Theory]
    [InlineData("png")]
    [InlineData("jpg")]
    [InlineData("webp")]
    public async Task OwnerUpload_AValidImage_SavesItUnderTheBook_AndMakesItTheCover(string type)
    {
        var (client, me) = await factory.LoginAsAsync();
        var bookId = await AddBookAsync(me.Id);
        var image = type switch { "png" => Png(), "jpg" => Jpeg(), _ => Webp() };
        byte[]? saved = null;
        string? savedKey = null;
        factory.FileStorage
            .Setup(s => s.SaveAsync(It.IsAny<Stream>(), It.Is<string>(k => k.StartsWith($"covers/{bookId}/")), It.IsAny<CancellationToken>()))
            .Callback((Stream content, string key, CancellationToken _) => { saved = TestFiles.ReadAll(content); savedKey = key; })
            .ReturnsAsync((Stream _, string key, CancellationToken _) => key);

        // The file name doesn't matter: the type comes from the content
        var response = await client.PutAsync(MyCoverUrl(bookId), TestFiles.Form(image, "anything.bin"), Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        saved.Should().Equal(image);
        savedKey.Should().MatchRegex(KeyPattern(bookId, type));
        var book = await BookAsync(bookId);
        book.CoverImageKey.Should().Be(savedKey);
        book.CoverImagePath.Should().MatchRegex(CoverUrlPattern(bookId));
        (await ResultOf(response)).Should().Be(book.CoverImagePath);
    }

    [Fact]
    public async Task OwnerUpload_TheCoverUrl_DoesntGiveAwayTheFile()
    {
        var (client, me) = await factory.LoginAsAsync();
        var bookId = await AddBookAsync(me.Id);

        await client.PutAsync(MyCoverUrl(bookId), TestFiles.Form(Png(), "cover.png"), Ct);

        var book = await BookAsync(bookId);
        var fileName = Path.GetFileNameWithoutExtension(book.CoverImageKey!);
        book.CoverImagePath.Should().NotContain(fileName);
    }

    [Fact]
    public async Task OwnerUpload_ToSomeoneElsesBook_Returns404_AndSavesNothing()
    {
        var (client, _) = await factory.LoginAsAsync();
        var other = await factory.CreateUserAsync();
        var bookId = await AddBookAsync(other.Id);

        var response = await client.PutAsync(MyCoverUrl(bookId), TestFiles.Form(Png(), "cover.png"), Ct);

        response.StatusCode.Should().Be(HttpStatusCode.NotFound);
        AssertNothingSavedFor(bookId);
        (await BookAsync(bookId)).CoverImagePath.Should().BeNull();
    }

    [Fact]
    public async Task OwnerUpload_ToASharedLibraryBook_Returns404_AndSavesNothing()
    {
        var (client, _) = await factory.LoginAsAsync();
        var bookId = await AddBookAsync(ownerId: null);

        var response = await client.PutAsync(MyCoverUrl(bookId), TestFiles.Form(Png(), "cover.png"), Ct);

        response.StatusCode.Should().Be(HttpStatusCode.NotFound);
        AssertNothingSavedFor(bookId);
    }

    [Fact]
    public async Task AdminUpload_ToASharedLibraryBook_MakesItTheCover()
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var bookId = await AddBookAsync(ownerId: null);

        var response = await admin.PutAsync(AdminCoverUrl(bookId), TestFiles.Form(Png(), "cover.png"), Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        var book = await BookAsync(bookId);
        book.CoverImagePath.Should().MatchRegex(CoverUrlPattern(bookId));
        book.CoverImageKey.Should().MatchRegex(KeyPattern(bookId, "png"));
    }

    [Fact]
    public async Task AdminUpload_ToSomeonesOwnBook_MakesItTheCover()
    {
        // Admins can fix anything on an own book, the cover included
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var owner = await factory.CreateUserAsync();
        var bookId = await AddBookAsync(owner.Id);

        var response = await admin.PutAsync(AdminCoverUrl(bookId), TestFiles.Form(Png(), "cover.png"), Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        (await BookAsync(bookId)).CoverImagePath.Should().MatchRegex(CoverUrlPattern(bookId));
    }

    [Fact]
    public async Task AdminUpload_AsANonAdmin_Returns403_AndSavesNothing()
    {
        var (client, me) = await factory.LoginAsAsync();
        var bookId = await AddBookAsync(me.Id);

        var response = await client.PutAsync(AdminCoverUrl(bookId), TestFiles.Form(Png(), "cover.png"), Ct);

        response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
        AssertNothingSavedFor(bookId);
    }

    [Fact]
    public async Task AdminUpload_ToABookThatDoesntExist_Returns404()
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);

        var response = await admin.PutAsync(AdminCoverUrl(int.MaxValue), TestFiles.Form(Png(), "cover.png"), Ct);

        response.StatusCode.Should().Be(HttpStatusCode.NotFound);
        AssertNothingSavedFor(int.MaxValue);
    }

    // ---- Upload: the file ----

    [Fact]
    public async Task Upload_Replacing_DeletesTheOldUpload_AndChangesTheUrl()
    {
        var (client, me) = await factory.LoginAsAsync();
        var bookId = await AddBookAsync(me.Id);
        await client.PutAsync(MyCoverUrl(bookId), TestFiles.Form(Png(), "first.png"), Ct);
        var first = await BookAsync(bookId);

        var response = await client.PutAsync(MyCoverUrl(bookId), TestFiles.Form(Png(), "second.png"), Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        factory.FileStorage.Verify(s => s.DeleteAsync(first.CoverImageKey!, It.IsAny<CancellationToken>()), Times.Once);
        // A new URL, so browsers don't keep showing the old cover
        (await BookAsync(bookId)).CoverImagePath.Should().NotBe(first.CoverImagePath);
    }

    [Fact]
    public async Task Upload_ReplacesAPastedUrl_AndDeletesNothing()
    {
        // A cover is a URL or an upload, never both
        var (client, me) = await factory.LoginAsAsync();
        var bookId = await AddBookAsync(me.Id, cover: "https://example.com/cover.jpg");

        var response = await client.PutAsync(MyCoverUrl(bookId), TestFiles.Form(Png(), "cover.png"), Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        (await BookAsync(bookId)).CoverImagePath.Should().MatchRegex(CoverUrlPattern(bookId));
        factory.FileStorage.Verify(s => s.DeleteAsync(It.Is<string>(k => k.Contains("example.com")), It.IsAny<CancellationToken>()), Times.Never);
    }

    public static TheoryData<string, byte[]> InvalidFiles => new()
    {
        // SVG can carry script, so it's never accepted, whatever it's called
        { "cover.svg", Encoding.UTF8.GetBytes("<svg xmlns=\"http://www.w3.org/2000/svg\"><script>alert(1)</script></svg>") },
        { "cover.gif", Pad("GIF89a"u8.ToArray(), 200) },
        { "renamed.png", Encoding.UTF8.GetBytes("just some text pretending to be an image") },
    };

    [Theory]
    [MemberData(nameof(InvalidFiles))]
    public async Task Upload_SomethingThatIsntJpegPngOrWebp_Returns400_AndSavesNothing(string fileName, byte[] content)
    {
        var (client, me) = await factory.LoginAsAsync();
        var bookId = await AddBookAsync(me.Id);

        var response = await client.PutAsync(MyCoverUrl(bookId), TestFiles.Form(content, fileName), Ct);

        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await response.Content.ReadAsStringAsync(Ct)).Should().Contain("Supported formats are JPEG, PNG and WebP.");
        AssertNothingSavedFor(bookId);
        (await BookAsync(bookId)).CoverImagePath.Should().BeNull();
    }

    [Fact]
    public async Task Upload_LargerThan2MB_Returns400_AndSavesNothing()
    {
        var (client, me) = await factory.LoginAsAsync();
        var bookId = await AddBookAsync(me.Id);

        var response = await client.PutAsync(MyCoverUrl(bookId), TestFiles.Form(Png(MaxSize + 1), "big.png"), Ct);

        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await response.Content.ReadAsStringAsync(Ct)).Should().Contain("Image must be under 2 MB.");
        AssertNothingSavedFor(bookId);
    }

    [Fact]
    public async Task Upload_Exactly2MB_Works()
    {
        var (client, me) = await factory.LoginAsAsync();
        var bookId = await AddBookAsync(me.Id);

        var response = await client.PutAsync(MyCoverUrl(bookId), TestFiles.Form(Png(MaxSize), "max.png"), Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
    }

    [Fact]
    public async Task Upload_EmptyFile_Returns400()
    {
        var (client, me) = await factory.LoginAsAsync();
        var bookId = await AddBookAsync(me.Id);

        var response = await client.PutAsync(MyCoverUrl(bookId), TestFiles.Form([], "empty.png"), Ct);

        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await response.Content.ReadAsStringAsync(Ct)).Should().Contain("No image was uploaded.");
        AssertNothingSavedFor(bookId);
    }

    // ---- Serving ----

    [Fact]
    public async Task Get_ServesTheBooksUpload_WithoutLogin_WithItsType_AndCachedForLong()
    {
        var owner = await factory.CreateUserAsync();
        var bookId = await AddBookAsync(owner.Id);
        var key = $"covers/{bookId}/{Guid.NewGuid():N}.webp";
        await SetUploadAsync(bookId, key);
        var image = Webp();
        factory.FileStorage
            .Setup(s => s.OpenReadAsync(key, It.IsAny<CancellationToken>()))
            .ReturnsAsync(() => new MemoryStream(image));
        using var client = factory.CreateClient();

        var response = await client.GetAsync((await BookAsync(bookId)).CoverImagePath, Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        response.Content.Headers.ContentType!.MediaType.Should().Be("image/webp");
        (await response.Content.ReadAsByteArrayAsync(Ct)).Should().Equal(image);
        // Every upload gets a new ?v=, so a URL never points to another image
        response.Headers.CacheControl!.Public.Should().BeTrue();
        response.Headers.CacheControl.MaxAge.Should().BeGreaterThanOrEqualTo(TimeSpan.FromDays(30));
        response.Headers.GetValues("X-Content-Type-Options").Should().Contain("nosniff");
    }

    [Fact]
    public async Task Get_ABookWithAPastedUrlOrNoCover_Returns404_WithoutTouchingStorage()
    {
        var owner = await factory.CreateUserAsync();
        var pasted = await AddBookAsync(owner.Id, cover: "https://example.com/cover.jpg");
        var none = await AddBookAsync(owner.Id);
        using var client = factory.CreateClient();

        (await client.GetAsync($"api/Library/{pasted}/cover", Ct)).StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await client.GetAsync($"api/Library/{none}/cover", Ct)).StatusCode.Should().Be(HttpStatusCode.NotFound);
        factory.FileStorage.Verify(
            s => s.OpenReadAsync(It.Is<string>(k => k.StartsWith($"covers/{pasted}/") || k.StartsWith($"covers/{none}/")), It.IsAny<CancellationToken>()),
            Times.Never);
    }

    [Fact]
    public async Task Get_ABookThatDoesntExist_Returns404()
    {
        using var client = factory.CreateClient();

        var response = await client.GetAsync($"api/Library/{int.MaxValue}/cover", Ct);

        response.StatusCode.Should().Be(HttpStatusCode.NotFound);
    }

    [Fact]
    public async Task Get_AFileMissingFromStorage_Returns404()
    {
        var owner = await factory.CreateUserAsync();
        var bookId = await AddBookAsync(owner.Id);
        await SetUploadAsync(bookId, $"covers/{bookId}/{Guid.NewGuid():N}.png");
        using var client = factory.CreateClient();

        var response = await client.GetAsync($"api/Library/{bookId}/cover", Ct);

        response.StatusCode.Should().Be(HttpStatusCode.NotFound);
    }

    // ---- Changing the cover through the edit save ----

    [Theory]
    [InlineData("https://example.com/new-cover.jpg")]
    [InlineData(null)]
    [InlineData("")]
    public async Task Edit_FromAnUploadToAPastedUrlOrNone_DeletesTheUpload(string? newCover)
    {
        var (client, me) = await factory.LoginAsAsync();
        var bookId = await AddBookAsync(me.Id);
        await client.PutAsync(MyCoverUrl(bookId), TestFiles.Form(Png(), "cover.png"), Ct);
        var uploadKey = (await BookAsync(bookId)).CoverImageKey!;

        var response = await client.PutAsJsonAsync($"api/my/books/{bookId}", EditBody(newCover), Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        var book = await BookAsync(bookId);
        book.CoverImagePath.Should().Be(string.IsNullOrEmpty(newCover) ? null : newCover);
        book.CoverImageKey.Should().BeNull();
        factory.FileStorage.Verify(s => s.DeleteAsync(uploadKey, It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task Edit_WithTheBooksCurrentCoverUrl_KeepsTheUpload()
    {
        var (client, me) = await factory.LoginAsAsync();
        var bookId = await AddBookAsync(me.Id);
        await client.PutAsync(MyCoverUrl(bookId), TestFiles.Form(Png(), "cover.png"), Ct);
        var before = await BookAsync(bookId);

        var response = await client.PutAsJsonAsync($"api/my/books/{bookId}", EditBody(before.CoverImagePath, title: "Same cover"), Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        var after = await BookAsync(bookId);
        after.CoverImagePath.Should().Be(before.CoverImagePath);
        after.CoverImageKey.Should().Be(before.CoverImageKey);
        factory.FileStorage.Verify(s => s.DeleteAsync(before.CoverImageKey!, It.IsAny<CancellationToken>()), Times.Never);
    }

    [Fact]
    public async Task Edit_WithAnotherBooksCoverUrl_IsJustAUrl_AndNeverTouchesTheOtherBooksFile()
    {
        // Saving another book's cover URL only shows that book's cover; changing it
        // again deletes nothing, because only a book's own key is ever deleted
        var (client, me) = await factory.LoginAsAsync();
        var otherOwner = await factory.CreateUserAsync();
        var otherBookId = await AddBookAsync(otherOwner.Id);
        var otherKey = $"covers/{otherBookId}/{Guid.NewGuid():N}.png";
        await SetUploadAsync(otherBookId, otherKey);
        var othersUrl = (await BookAsync(otherBookId)).CoverImagePath;
        var bookId = await AddBookAsync(me.Id);

        var saved = await client.PutAsJsonAsync($"api/my/books/{bookId}", EditBody(othersUrl), Ct);
        var cleared = await client.PutAsJsonAsync($"api/my/books/{bookId}", EditBody(null), Ct);

        saved.StatusCode.Should().Be(HttpStatusCode.OK, await saved.Content.ReadAsStringAsync(Ct));
        cleared.StatusCode.Should().Be(HttpStatusCode.OK, await cleared.Content.ReadAsStringAsync(Ct));
        factory.FileStorage.Verify(s => s.DeleteAsync(otherKey, It.IsAny<CancellationToken>()), Times.Never);
        var other = await BookAsync(otherBookId);
        other.CoverImageKey.Should().Be(otherKey);
        other.CoverImagePath.Should().Be(othersUrl);
    }

    [Fact]
    public async Task Add_WithAnotherBooksCoverUrl_IsJustAUrl()
    {
        var (client, me) = await factory.LoginAsAsync();
        var otherBookId = await AddBookAsync(me.Id);
        await SetUploadAsync(otherBookId, $"covers/{otherBookId}/{Guid.NewGuid():N}.png");
        var othersUrl = (await BookAsync(otherBookId)).CoverImagePath;

        var response = await client.PostAsJsonAsync("api/my/books", EditBody(othersUrl, title: "Borrowed cover"), Ct);

        response.StatusCode.Should().Be(HttpStatusCode.Created, await response.Content.ReadAsStringAsync(Ct));
        var added = await factory.WithDbAsync(db => db.Books.AsNoTracking().SingleAsync(b => b.Title == "Borrowed cover", Ct));
        added.CoverImageKey.Should().BeNull();
    }

    // ---- Where the book sorts ----

    // "Newest first" goes by DateAdded: an edit or a new cover mustn't move the book up
    [Theory]
    [InlineData("owner")]
    [InlineData("admin")]
    public async Task EditAndUpload_KeepTheDateTheBookWasAdded(string who)
    {
        var (client, me) = who == "owner" ? await factory.LoginAsAsync() : await factory.LoginAsAsync(Roles.Admin);
        var bookId = await AddBookAsync(who == "owner" ? me.Id : null);
        var added = new DateTime(2024, 3, 1, 12, 0, 0, DateTimeKind.Utc);
        await factory.WithDbAsync(async db =>
        {
            var book = await db.Books.SingleAsync(b => b.BookId == bookId, Ct);
            book.DateAdded = added;
            await db.SaveChangesAsync(Ct);
        });
        var (bookUrl, coverUrl, type) = who == "owner"
            ? ($"api/my/books/{bookId}", MyCoverUrl(bookId), BookTypeEnums.Paperback)
            : ($"api/Book/{bookId}", AdminCoverUrl(bookId), BookTypeEnums.EBook);

        var edit = await client.PutAsJsonAsync(bookUrl, EditBody("https://example.com/cover.jpg", "Edited", type), Ct);
        var upload = await client.PutAsync(coverUrl, TestFiles.Form(Png(), "cover.png"), Ct);

        edit.StatusCode.Should().Be(HttpStatusCode.OK, await edit.Content.ReadAsStringAsync(Ct));
        upload.StatusCode.Should().Be(HttpStatusCode.OK, await upload.Content.ReadAsStringAsync(Ct));
        (await BookAsync(bookId)).DateAdded.Should().Be(added);
    }

    // ---- Deleting the book ----

    [Fact]
    public async Task OwnerDelete_ABookWithAnUploadedCover_DeletesTheFile()
    {
        var (client, me) = await factory.LoginAsAsync();
        var bookId = await AddBookAsync(me.Id);
        var key = $"covers/{bookId}/{Guid.NewGuid():N}.png";
        await SetUploadAsync(bookId, key);

        var response = await client.DeleteAsync($"api/my/books/{bookId}", Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        factory.FileStorage.Verify(s => s.DeleteAsync(key, It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task AdminDelete_ABookWithAnUploadedCover_DeletesTheFile()
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var bookId = await AddBookAsync(ownerId: null);
        var key = $"covers/{bookId}/{Guid.NewGuid():N}.png";
        await SetUploadAsync(bookId, key);

        var response = await admin.DeleteAsync($"api/Book/{bookId}", Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        factory.FileStorage.Verify(s => s.DeleteAsync(key, It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task Delete_ABookWithAPastedUrl_DeletesNoCoverFile()
    {
        var (client, me) = await factory.LoginAsAsync();
        var bookId = await AddBookAsync(me.Id, cover: "https://example.com/cover.jpg");

        var response = await client.DeleteAsync($"api/my/books/{bookId}", Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        factory.FileStorage.Verify(s => s.DeleteAsync(It.Is<string>(k => k.StartsWith($"covers/{bookId}/") || k.Contains("example.com")), It.IsAny<CancellationToken>()), Times.Never);
    }

    // ---- Helpers ----

    /// <summary>What the add/edit form sends: every field.</summary>
    private static object EditBody(string? coverImagePath, string title = "Test book", BookTypeEnums bookType = BookTypeEnums.Paperback) => new
    {
        title,
        author = "Test Author",
        bookDescription = "A description",
        publicationYear = 2020,
        coverImagePath,
        genre = GenreEnums.Fiction,
        bookType,
        language = LanguageEnums.English,
    };

    private Task<int> AddBookAsync(string? ownerId, string? cover = null) =>
        factory.WithDbAsync(async db =>
        {
            // Shared-library books are e-books, own books physical
            var book = TestData.Book("Cover test", ownerId == null ? BookTypeEnums.EBook : BookTypeEnums.Paperback, BookStatusEnum.Available);
            book.OwnerId = ownerId;
            book.CoverImagePath = cover;
            db.Books.Add(book);
            await db.SaveChangesAsync(Ct);
            return book.BookId;
        });

    /// <summary>A book with an uploaded cover, as an upload leaves it.</summary>
    private Task SetUploadAsync(int bookId, string key) =>
        factory.WithDbAsync(async db =>
        {
            var book = await db.Books.SingleAsync(b => b.BookId == bookId, Ct);
            book.CoverImageKey = key;
            book.CoverImagePath = $"api/Library/{bookId}/cover?v={Guid.NewGuid():N}";
            await db.SaveChangesAsync(Ct);
        });

    private static byte[] Pad(byte[] start, int size)
    {
        var bytes = new byte[size];
        start.CopyTo(bytes, 0);
        return bytes;
    }

    private Task<Book> BookAsync(int bookId) => factory.WithDbAsync(db =>
        db.Books.AsNoTracking().SingleAsync(b => b.BookId == bookId, Ct));

    private static async Task<string?> ResultOf(HttpResponseMessage response)
    {
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync(Ct));
        return json.RootElement.GetProperty("result").GetString();
    }

    private void AssertNothingSavedFor(int bookId) =>
        factory.FileStorage.Verify(
            s => s.SaveAsync(It.IsAny<Stream>(), It.Is<string>(k => k.StartsWith($"covers/{bookId}/")), It.IsAny<CancellationToken>()),
            Times.Never);
}
