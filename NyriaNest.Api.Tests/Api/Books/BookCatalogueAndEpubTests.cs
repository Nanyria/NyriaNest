using AwesomeAssertions;
using Microsoft.EntityFrameworkCore;
using Moq;
using NyriaNest.Api.Tests.TestSupport;
using NyriaNest.Domain.Constants;
using NyriaNest.Domain.Entities;
using NyriaNest.Domain.Enums;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json.Nodes;

namespace NyriaNest.Api.Tests.Api.Books;

/// <summary>
/// #116: characterization tests for the BookService / EpubService endpoints that had none,
/// so the move to Books/ and the controller split keep them working as they do today.
/// - GET api/Book/catalogue (admin catalogue: search, filters, sorting, paging)
/// - GET api/Book/{id}/epub (download)
/// - DELETE api/Book/{id}/epub
/// The server is shared by the tests in this class, so each test tags its books
/// with a unique word and searches for it.
/// </summary>
public class BookCatalogueAndEpubTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    // ---- GET api/Book/catalogue ----

    [Fact]
    public async Task Catalogue_SearchesTitleAndAuthor_IgnoringCase_SortedByTitle_InPages()
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var tag = Tag();
        await AddBooksAsync(
            Book($"C {tag}"),
            Book($"A {tag}"),
            Book("B by author", author: $"Author {tag}"),
            Book("Something else"));

        var page1 = await CatalogueAsync(admin, $"q={tag.ToUpperInvariant()}&pageSize=2");
        var page2 = await CatalogueAsync(admin, $"q={tag}&pageSize=2&page=2");

        Titles(page1).Should().Equal($"A {tag}", "B by author");
        Titles(page2).Should().Equal($"C {tag}");
        ((int)page2["totalCount"]!).Should().Be(3);
        ((int)page2["page"]!).Should().Be(2);
        ((int)page2["pageSize"]!).Should().Be(2);
    }

    [Fact]
    public async Task Catalogue_PageSize_IsKeptBetween1And50()
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);

        var tooBig = await CatalogueAsync(admin, "pageSize=500&page=0");
        var tooSmall = await CatalogueAsync(admin, "pageSize=0");

        ((int)tooBig["pageSize"]!).Should().Be(50);
        ((int)tooBig["page"]!).Should().Be(1);
        ((int)tooSmall["pageSize"]!).Should().Be(1);
    }

    [Fact]
    public async Task Catalogue_FilteredByOwner_ListsOnlyThatUsersBooks_WithWhoHasThem()
    {
        // #63: the user details page lists the books a user owns, and what's lent out to whom
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var owner = await factory.CreateUserAsync();
        var someoneElse = await factory.CreateUserAsync();
        await factory.AddBookAsync(owner.Id, "A on the shelf");
        await factory.AddLentBookAsync(owner.Id, borrowerName: "Kim", title: "B lent out");
        await factory.AddBookAsync(someoneElse.Id, "Not theirs");
        await factory.AddBookAsync(title: "Shared library book");

        var page = await CatalogueAsync(admin, $"ownerId={owner.Id}");

        Titles(page).Should().Equal("A on the shelf", "B lent out");
        ((int)page["totalCount"]!).Should().Be(2);
        ((string?)page["items"]![1]!["borrowerName"]).Should().Be("Kim");
    }

    // #136: one genre chosen, and a book is found when it has that genre among its genres
    [Theory]
    [InlineData("Children")]
    [InlineData("Fantasy")]
    public async Task Catalogue_GenreFilter_FindsABookUnderEachOfItsGenres_AndShowsThemAll(string genre)
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var tag = Tag();
        var both = Book($"Both {tag}");
        both.Genres = TestData.Genres(GenreEnums.Children, GenreEnums.Fantasy);
        var neither = Book($"Neither {tag}");
        neither.Genres = TestData.Genres(GenreEnums.Horror);
        await AddBooksAsync(both, neither);

        var page = await CatalogueAsync(admin, $"q={tag}&genre={genre}");

        Titles(page).Should().Equal($"Both {tag}");
        page["items"]![0]!["genres"]!.AsArray().Select(g => (GenreEnums)(int)g!)
            .Should().BeEquivalentTo(new[] { GenreEnums.Children, GenreEnums.Fantasy });
    }

    [Fact]
    public async Task Library_ShowsEveryGenreOfABook()
    {
        var (client, _) = await factory.LoginAsAsync(Roles.User);
        var book = await AddEbookWithFileAsync(Tag(), b => b.Genres = TestData.Genres(GenreEnums.Children, GenreEnums.Fantasy));

        var entry = await LibraryEntryAsync(client, book.BookId);

        entry["genres"]!.AsArray().Select(g => (GenreEnums)(int)g!)
            .Should().BeEquivalentTo(new[] { GenreEnums.Children, GenreEnums.Fantasy });
        entry.ContainsKey("genre").Should().BeFalse();
    }

    [Fact]
    public async Task Catalogue_SortYearDesc_PutsTheNewestFirst()
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var tag = Tag();
        await AddBooksAsync(Book($"Old {tag}", year: 1990), Book($"New {tag}", year: 2010), Book($"Mid {tag}", year: 2000));

        var result = await CatalogueAsync(admin, $"q={tag}&sort=YearDesc");

        Titles(result).Should().Equal($"New {tag}", $"Mid {tag}", $"Old {tag}");
    }

    [Fact]
    public async Task Catalogue_StatusFilter_IsWorkedOutFromLoansAndReservations()
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var reader = await factory.CreateUserAsync();
        var tag = Tag();
        var free = Book($"Free {tag}");
        var lent = Book($"Lent {tag}");
        var reserved = Book($"Reserved {tag}");
        await AddBooksAsync(free, lent, reserved);
        await factory.WithDbAsync(async db =>
        {
            db.CheckOutItems.Add(new() { BookId = lent.BookId, UserId = reader.Id, CheckOutDate = DateTime.UtcNow, ReturnDate = DateTime.UtcNow.AddDays(14) });
            db.ReservationItems.Add(new() { BookId = reserved.BookId, UserId = reader.Id, ReservationDate = DateTime.UtcNow });
            await db.SaveChangesAsync(Ct);
        });

        Titles(await CatalogueAsync(admin, $"q={tag}&status=available")).Should().Equal($"Free {tag}");
        Titles(await CatalogueAsync(admin, $"q={tag}&status=checkedOut")).Should().Equal($"Lent {tag}");
        Titles(await CatalogueAsync(admin, $"q={tag}&status=reserved")).Should().Equal($"Reserved {tag}");
        Titles(await CatalogueAsync(admin, $"q={tag}&status=overdue")).Should().BeEmpty();
    }

    // #85: due today is not overdue; overdue = the due day is before today. A due date is
    // midnight of its day, so "before now" made a book overdue all through its due day
    // (Loans and Owned books already go by the day).
    [Fact]
    public async Task Catalogue_Overdue_IsADueDayBeforeToday_NotTheDueDayItself()
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var tag = Tag();
        var yesterday = Book($"A due yesterday {tag}");
        var today = Book($"B due today {tag}");
        var tomorrow = Book($"C due tomorrow {tag}");
        await AddBooksAsync(yesterday, today, tomorrow);
        var midnight = DateTime.UtcNow.Date;
        await factory.WithDbAsync(async db =>
        {
            foreach (var (book, dueInDays) in new[] { (yesterday, -1), (today, 0), (tomorrow, 1) })
                db.CheckOutItems.Add(new() { BookId = book.BookId, BorrowerName = "Ruth (neighbour)", CheckOutDate = midnight.AddDays(-20), ReturnDate = midnight.AddDays(dueInDays) });
            await db.SaveChangesAsync(Ct);
        });

        Titles(await CatalogueAsync(admin, $"q={tag}&status=overdue")).Should().Equal($"A due yesterday {tag}");
        var items = (await CatalogueAsync(admin, $"q={tag}"))["items"]!.AsArray();
        items.Select(i => (bool)i!["isOverdue"]!).Should().Equal(true, false, false);
    }

    [Fact]
    public async Task Catalogue_ShowsTheBorrower_DueDate_AndNextInLine()
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var borrower = await factory.CreateUserAsync();
        var waiting = await factory.CreateUserAsync();
        var tag = Tag();
        var book = Book($"Busy {tag}");
        await AddBooksAsync(book);
        var due = DateTime.UtcNow.AddDays(14);
        await factory.WithDbAsync(async db =>
        {
            db.CheckOutItems.Add(new() { BookId = book.BookId, UserId = borrower.Id, CheckOutDate = DateTime.UtcNow, ReturnDate = due });
            db.ReservationItems.Add(new() { BookId = book.BookId, UserId = waiting.Id, ReservationDate = DateTime.UtcNow });
            await db.SaveChangesAsync(Ct);
        });

        var item = (await CatalogueAsync(admin, $"q={tag}"))["items"]![0]!;

        ((int)item["bookId"]!).Should().Be(book.BookId);
        ((string)item["borrowerName"]!).Should().Be(borrower.UserName);
        ((DateTime)item["dueDate"]!).Should().BeCloseTo(due, TimeSpan.FromSeconds(1));
        ((bool)item["isOverdue"]!).Should().BeFalse();
        ((string)item["nextInLineName"]!).Should().Be(waiting.UserName);
        ((bool)item["hasEpub"]!).Should().BeFalse();
    }

    // #83 step 8a: an owner lends to a name (someone without an account)
    [Fact]
    public async Task Catalogue_ShowsTheBorrowerName_OfALoanByName()
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var owner = await factory.CreateUserAsync();
        var tag = Tag();
        var book = Book($"Lent {tag}");
        book.OwnerId = owner.Id;
        await AddBooksAsync(book);
        await factory.WithDbAsync(async db =>
        {
            db.CheckOutItems.Add(new() { BookId = book.BookId, BorrowerName = "Ruth (neighbour)", CheckOutDate = DateTime.UtcNow, ReturnDate = DateTime.UtcNow.AddDays(14) });
            await db.SaveChangesAsync(Ct);
        });

        var item = (await CatalogueAsync(admin, $"q={tag}"))["items"]![0]!;

        ((string)item["borrowerName"]!).Should().Be("Ruth (neighbour)");
    }

    // #83 step 8a: whose book it is; no owner = the shared library
    [Fact]
    public async Task Catalogue_ShowsTheOwner_AndNoOwnerForSharedBooks()
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var owner = await factory.CreateUserAsync();
        var tag = Tag();
        var owned = Book($"A owned {tag}");
        owned.OwnerId = owner.Id;
        var shared = Book($"B shared {tag}", type: BookTypeEnums.EBook);
        await AddBooksAsync(owned, shared);

        var items = (await CatalogueAsync(admin, $"q={tag}"))["items"]!.AsArray();

        items.Select(i => (int)i!["bookId"]!).Should().Equal(owned.BookId, shared.BookId);
        ((string?)items[0]!["ownerId"]).Should().Be(owner.Id);
        ((string?)items[0]!["ownerName"]).Should().Be(owner.UserName);
        ((string?)items[1]!["ownerId"]).Should().BeNull();
        ((string?)items[1]!["ownerName"]).Should().BeNull();
    }

    [Fact]
    public async Task Catalogue_StatusFilter_TellsBooksOnTheShelfFromEbooksWithAndWithoutAFile()
    {
        // #83: Available is for physical books; an e-book is Ready (has an EPUB) or
        // NoFile. Like Overdue, neither is stored. A taken-down book is in none of them.
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var tag = Tag();
        var lent = Book($"Lent {tag}");
        var withFile = Book($"With file {tag}", type: BookTypeEnums.EBook);
        withFile.EpubFileKey = $"{tag}/book.epub";
        var removed = Book($"Removed {tag}", type: BookTypeEnums.EBook);
        removed.EpubFileKey = $"{tag}/removed.epub";
        removed.AdminStatus = BookStatusEnum.Removed;
        await AddBooksAsync(Book($"Paper {tag}"), lent, withFile, Book($"Without file {tag}", type: BookTypeEnums.EBook), removed);
        await factory.WithDbAsync(async db =>
        {
            db.CheckOutItems.Add(new() { BookId = lent.BookId, BorrowerName = "Ruth (neighbour)", CheckOutDate = DateTime.UtcNow, ReturnDate = DateTime.UtcNow.AddDays(14) });
            await db.SaveChangesAsync(Ct);
        });

        Titles(await CatalogueAsync(admin, $"q={tag}&status=available")).Should().Equal($"Paper {tag}");
        Titles(await CatalogueAsync(admin, $"q={tag}&status=ready")).Should().Equal($"With file {tag}");
        Titles(await CatalogueAsync(admin, $"q={tag}&status=noFile")).Should().Equal($"Without file {tag}");
    }

    // #134: Lost is the owner's (BookStatus), Removed the admin's (AdminStatus); a book
    // can be both, and the list sends both so the page can show Removed first
    [Fact]
    public async Task Catalogue_ABookLostAndRemoved_SendsBothStatuses_AndIsFoundUnderRemoved()
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var owner = await factory.CreateUserAsync();
        var tag = Tag();
        var book = Book($"Lost and removed {tag}");
        book.OwnerId = owner.Id;
        TestData.TakeDown(book, BookStatusEnum.Lost);
        TestData.TakeDown(book, BookStatusEnum.Removed);
        await AddBooksAsync(book);

        var item = (await CatalogueAsync(admin, $"q={tag}"))["items"]![0]!;

        ((int)item["bookStatus"]!).Should().Be((int)BookStatusEnum.Lost);
        ((int?)item["adminStatus"]).Should().Be((int)BookStatusEnum.Removed);
        Titles(await CatalogueAsync(admin, $"q={tag}&status=removed")).Should().Equal($"Lost and removed {tag}");
    }

    [Theory]
    [InlineData("returned")]
    [InlineData("added")]
    public async Task Catalogue_FilteringByReturnedOrAdded_Returns400(string status)
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);

        var response = await admin.GetAsync($"api/Book/catalogue?status={status}", Ct);

        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await response.Content.ReadAsStringAsync(Ct)).Should().Contain("Can't filter by");
    }

    // ---- GET api/Book/{bookId}/epub ----

    // #83, #87: a reader can read any e-book they can see (BookVisibility), no loan needed, and
    // a book they can't see is a 404, so its existence is never confirmed. Only the owner may
    // download (ADR 0003), and admins for the shared library; everyone else reads in the app (#27).
    // A reader who may read but not download gets 403.
    // The Library sends the same answers as canRead / canDownload.

    [Fact]
    public async Task Download_OfASharedEbook_ByAnAdmin_ReturnsTheFile_NamedAfterTheTitle()
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var tag = Tag();
        var book = await AddEbookWithFileAsync($"{tag}/Part");
        var content = StoreFile(book.EpubFileKey!);

        var response = await admin.GetAsync($"api/Book/{book.BookId}/epub", Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK, "admins look after the shared library");
        response.Content.Headers.ContentType!.MediaType.Should().Be("application/epub+zip");
        response.Content.Headers.ContentDisposition!.FileName!.Trim('"').Should().Be($"{tag}_Part.epub",
            "characters that aren't allowed in file names become _");
        (await response.Content.ReadAsByteArrayAsync(Ct)).Should().Equal(content);
    }

    [Fact]
    public async Task Download_ByTheOwner_ReturnsTheFile()
    {
        var (client, user) = await factory.LoginAsAsync(Roles.User);
        var book = await AddEbookWithFileAsync(Tag(), b => b.OwnerId = user.Id);
        var content = StoreFile(book.EpubFileKey!);

        var response = await client.GetAsync($"api/Book/{book.BookId}/epub", Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        (await response.Content.ReadAsByteArrayAsync(Ct)).Should().Equal(content);
        var entry = await LibraryEntryAsync(client, book.BookId);
        ((bool)entry["canRead"]!).Should().BeTrue();
        ((bool)entry["canDownload"]!).Should().BeTrue();
    }

    public enum Whose { Shared, FriendSharingEbooks }

    [Theory]
    [InlineData(Whose.Shared)]
    [InlineData(Whose.FriendSharingEbooks)]
    public async Task Download_ByAReaderWhoIsntTheOwner_Returns403_TheyReadInTheApp(Whose whose)
    {
        var (client, me) = await factory.LoginAsAsync(Roles.User);
        string? ownerId = null;
        if (whose == Whose.FriendSharingEbooks)
        {
            var friend = await factory.CreateUserAsync();
            await factory.BefriendAsync(friend, me, requesterShares: false, requesterSharesEbooks: true);
            ownerId = friend.Id;
        }
        var book = await AddEbookWithFileAsync(Tag(), b => b.OwnerId = ownerId);
        StoreFile(book.EpubFileKey!);

        var response = await client.GetAsync($"api/Book/{book.BookId}/epub", Ct);

        response.StatusCode.Should().Be(HttpStatusCode.Forbidden, "only the owner downloads (ADR 0003)");
        var entry = await LibraryEntryAsync(client, book.BookId);
        ((bool)entry["canRead"]!).Should().BeTrue();
        ((bool)entry["canDownload"]!).Should().BeFalse();
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task Download_ByAReader_OfAnEbookTheyCantSee_Returns404(bool aFriendSharingOnlyPhysicalBooks)
    {
        // Someone else's e-book, or a friend's who shares their physical library but not e-books
        var (reader, me) = await factory.LoginAsAsync(Roles.User);
        var owner = await factory.CreateUserAsync();
        if (aFriendSharingOnlyPhysicalBooks)
            await factory.BefriendAsync(owner, me);
        var book = await AddEbookWithFileAsync(Tag(), b => b.OwnerId = owner.Id);
        StoreFile(book.EpubFileKey!);

        var response = await reader.GetAsync($"api/Book/{book.BookId}/epub", Ct);

        response.StatusCode.Should().Be(HttpStatusCode.NotFound);
    }

    [Theory]
    [InlineData(BookStatusEnum.Lost)]
    [InlineData(BookStatusEnum.Removed)]
    public async Task Download_ByAReader_OfAHiddenSharedEbook_Returns404(BookStatusEnum adminStatus)
    {
        var (reader, _) = await factory.LoginAsAsync(Roles.User);
        var book = await AddEbookWithFileAsync(Tag(), b => TestData.TakeDown(b, adminStatus));
        StoreFile(book.EpubFileKey!);

        var response = await reader.GetAsync($"api/Book/{book.BookId}/epub", Ct);

        response.StatusCode.Should().Be(HttpStatusCode.NotFound);
    }

    [Fact]
    public async Task Download_ByAnAdmin_OfARemovedEbook_ReturnsTheFile()
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var book = await AddEbookWithFileAsync(Tag(), b => b.AdminStatus = BookStatusEnum.Removed);
        var content = StoreFile(book.EpubFileKey!);

        var response = await admin.GetAsync($"api/Book/{book.BookId}/epub", Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK, "admins can read every book, e.g. to check an uploaded file");
        (await response.Content.ReadAsByteArrayAsync(Ct)).Should().Equal(content);
    }

    [Fact]
    public async Task Download_ByAnAdmin_OfAMembersEbook_Returns403()
    {
        // #87: admins see a member's e-book (to remove it if it isn't allowed, ADR 0003) but don't download it
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var owner = await factory.CreateUserAsync();
        var book = await AddEbookWithFileAsync(Tag(), b => b.OwnerId = owner.Id);
        StoreFile(book.EpubFileKey!);

        var response = await admin.GetAsync($"api/Book/{book.BookId}/epub", Ct);

        response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
    }

    [Fact]
    public async Task Download_OfABookWithoutAnEpub_OrAnUnknownBook_Returns404()
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var book = Book(Tag(), type: BookTypeEnums.EBook);
        await AddBooksAsync(book);

        (await admin.GetAsync($"api/Book/{book.BookId}/epub", Ct)).StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await admin.GetAsync("api/Book/999999/epub", Ct)).StatusCode.Should().Be(HttpStatusCode.NotFound);
    }

    [Fact]
    public async Task Download_WhenTheFileIsMissingFromStorage_Returns404()
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var book = await AddEbookWithFileAsync(Tag());
        factory.FileStorage
            .Setup(s => s.OpenReadAsync(book.EpubFileKey!, It.IsAny<CancellationToken>()))
            .ReturnsAsync((Stream?)null);

        var response = await admin.GetAsync($"api/Book/{book.BookId}/epub", Ct);

        response.StatusCode.Should().Be(HttpStatusCode.NotFound);
    }

    // ---- GET api/Book/{bookId}/epub/read ----

    // #27: the in-app reader fetches the file here. Anyone who can read (EbookAccess.CanRead) gets
    // it, including readers who may not download it. It is served inline, with no file name, and not
    // cached, so the app doesn't offer it as a download (this isn't copy protection).
    // A book you can't see, or one without a file, is a 404; an admin on a member's e-book a 403.
    // My place in the book (#179, GET/PUT api/Book/{id}/progress) follows the same rule; the rest of
    // how the place works is in ReadingProgressTests.

    public enum Reader { SharedLibrary, Owner, FriendSharingEbooks, AdminOfARemovedSharedEbook }

    [Theory]
    [InlineData(Reader.SharedLibrary)]
    [InlineData(Reader.Owner)]
    [InlineData(Reader.FriendSharingEbooks)]
    [InlineData(Reader.AdminOfARemovedSharedEbook)]
    public async Task Read_BySomeoneWhoCanRead_ReturnsTheFile_InlineAndNotCached(Reader who)
    {
        var (reader, me) = await factory.LoginAsAsync(who == Reader.AdminOfARemovedSharedEbook ? Roles.Admin : Roles.User);
        string? ownerId = null;
        if (who == Reader.Owner)
            ownerId = me.Id;
        if (who == Reader.FriendSharingEbooks)
        {
            var friend = await factory.CreateUserAsync();
            await factory.BefriendAsync(friend, me, requesterShares: false, requesterSharesEbooks: true);
            ownerId = friend.Id;
        }
        var book = await AddEbookWithFileAsync(Tag(), b =>
        {
            b.OwnerId = ownerId;
            if (who == Reader.AdminOfARemovedSharedEbook)
                b.AdminStatus = BookStatusEnum.Removed;
        });
        var content = StoreFile(book.EpubFileKey!);

        var response = await reader.GetAsync($"api/Book/{book.BookId}/epub/read", Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        response.Content.Headers.ContentType!.MediaType.Should().Be("application/epub+zip");
        response.Content.Headers.ContentDisposition.Should().BeNull("the file is for the reader, not a download");
        response.Headers.CacheControl!.NoStore.Should().BeTrue();
        (await response.Content.ReadAsByteArrayAsync(Ct)).Should().Equal(content);
        (await SavePlaceAsync(reader, book.BookId)).StatusCode.Should().Be(HttpStatusCode.NoContent);
        (await reader.GetAsync(ProgressUrl(book.BookId), Ct)).StatusCode.Should().Be(HttpStatusCode.OK);
    }

    public enum Stranger { FriendSharingOnlyPhysicalBooks, FriendOfAFriend }

    [Theory]
    [InlineData(Stranger.FriendSharingOnlyPhysicalBooks)]
    [InlineData(Stranger.FriendOfAFriend)]
    public async Task Read_OfAnEbookTheyCantSee_Returns404(Stranger who)
    {
        var (reader, me) = await factory.LoginAsAsync(Roles.User);
        var owner = await factory.CreateUserAsync();
        if (who == Stranger.FriendSharingOnlyPhysicalBooks)
            await factory.BefriendAsync(owner, me);
        else
        {
            // The owner shares e-books with my friend, not with me
            var friend = await factory.CreateUserAsync();
            await factory.BefriendAsync(owner, friend, requesterSharesEbooks: true);
            await factory.BefriendAsync(friend, me, requesterSharesEbooks: true);
        }
        var book = await AddEbookWithFileAsync(Tag(), b => b.OwnerId = owner.Id);
        StoreFile(book.EpubFileKey!);

        var response = await reader.GetAsync($"api/Book/{book.BookId}/epub/read", Ct);

        response.StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await SavePlaceAsync(reader, book.BookId)).StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await reader.GetAsync(ProgressUrl(book.BookId), Ct)).StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await PlacesSavedFor(book.BookId)).Should().Be(0);
    }

    [Fact]
    public async Task Read_ByAnAdmin_OfAMembersEbook_Returns403()
    {
        // ADR 0003: admins see a member's e-book, to remove it if it isn't allowed, but don't read it
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var owner = await factory.CreateUserAsync();
        var book = await AddEbookWithFileAsync(Tag(), b => b.OwnerId = owner.Id);
        StoreFile(book.EpubFileKey!);

        var response = await admin.GetAsync($"api/Book/{book.BookId}/epub/read", Ct);

        response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
        (await SavePlaceAsync(admin, book.BookId)).StatusCode.Should().Be(HttpStatusCode.Forbidden);
        (await admin.GetAsync(ProgressUrl(book.BookId), Ct)).StatusCode.Should().Be(HttpStatusCode.Forbidden);
        (await PlacesSavedFor(book.BookId)).Should().Be(0);
    }

    [Fact]
    public async Task Read_OfABookWithoutAFile_OrAnUnknownBook_OrAFileMissingFromStorage_Returns404()
    {
        var (reader, me) = await factory.LoginAsAsync(Roles.User);
        var noFile = Book(Tag(), type: BookTypeEnums.EBook);
        var myPaperback = Book(Tag()); // only e-books have a place (#179); a physical book has only its state
        myPaperback.OwnerId = me.Id;
        await AddBooksAsync(noFile, myPaperback);
        var missing = await AddEbookWithFileAsync(Tag());
        factory.FileStorage
            .Setup(s => s.OpenReadAsync(missing.EpubFileKey!, It.IsAny<CancellationToken>()))
            .ReturnsAsync((Stream?)null);

        (await reader.GetAsync($"api/Book/{noFile.BookId}/epub/read", Ct)).StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await reader.GetAsync("api/Book/999999/epub/read", Ct)).StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await reader.GetAsync($"api/Book/{missing.BookId}/epub/read", Ct)).StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await SavePlaceAsync(reader, noFile.BookId)).StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await SavePlaceAsync(reader, 999999)).StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await reader.GetAsync(ProgressUrl(noFile.BookId), Ct)).StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await SavePlaceAsync(reader, myPaperback.BookId)).StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await reader.GetAsync(ProgressUrl(myPaperback.BookId), Ct)).StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await PlacesSavedFor(myPaperback.BookId)).Should().Be(0);
    }

    // ---- DELETE api/Book/{bookId}/epub ----

    [Fact]
    public async Task Delete_RemovesTheFile_AndClearsTheBooksEpubFields()
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var book = await AddEbookWithFileAsync(Tag());
        var key = book.EpubFileKey!;

        var response = await admin.DeleteAsync($"api/Book/{book.BookId}/epub", Ct);

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        ((bool)(await response.Content.ReadFromJsonAsync<JsonObject>(Ct))!["result"]!).Should().BeTrue();
        factory.FileStorage.Verify(s => s.DeleteAsync(key, It.IsAny<CancellationToken>()), Times.Once);
        var saved = await factory.WithDbAsync(db => db.Books.SingleAsync(b => b.BookId == book.BookId, Ct));
        saved.EpubFileKey.Should().BeNull();
        saved.EpubFileName.Should().BeNull();
        saved.EpubFileSize.Should().BeNull();
    }

    [Fact]
    public async Task Delete_ABookWithoutAnEpub_OrAnUnknownBook_Returns404()
    {
        var (admin, _) = await factory.LoginAsAsync(Roles.Admin);
        var book = Book(Tag(), type: BookTypeEnums.EBook);
        await AddBooksAsync(book);

        var noFile = await admin.DeleteAsync($"api/Book/{book.BookId}/epub", Ct);
        var unknown = await admin.DeleteAsync("api/Book/999999/epub", Ct);

        noFile.StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await noFile.Content.ReadAsStringAsync(Ct)).Should().Contain("This book has no EPUB file.");
        unknown.StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await unknown.Content.ReadAsStringAsync(Ct)).Should().Contain("Book 999999 was not found.");
    }

    [Fact]
    public async Task Delete_OfASharedLibraryEbook_IsForAdminsOnly()
    {
        var (reader, _) = await factory.LoginAsAsync(Roles.User);
        var book = await AddEbookWithFileAsync(Tag());

        var response = await reader.DeleteAsync($"api/Book/{book.BookId}/epub", Ct);

        response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
        var saved = await factory.WithDbAsync(db => db.Books.SingleAsync(b => b.BookId == book.BookId, Ct));
        saved.EpubFileKey.Should().Be(book.EpubFileKey);
    }

    [Fact]
    public async Task Delete_ByTheOwner_RemovesTheFile_ButSomeoneElsesLooksMissing()
    {
        var (owner, me) = await factory.LoginAsAsync(Roles.User);
        var (stranger, _) = await factory.LoginAsAsync(Roles.User);
        var book = await AddEbookWithFileAsync(Tag(), b => b.OwnerId = me.Id);

        var byStranger = await stranger.DeleteAsync($"api/Book/{book.BookId}/epub", Ct);
        var byOwner = await owner.DeleteAsync($"api/Book/{book.BookId}/epub", Ct);

        byStranger.StatusCode.Should().Be(HttpStatusCode.NotFound);
        byOwner.StatusCode.Should().Be(HttpStatusCode.OK);
        factory.FileStorage.Verify(s => s.DeleteAsync(book.EpubFileKey!, It.IsAny<CancellationToken>()), Times.Once);
        var saved = await factory.WithDbAsync(db => db.Books.SingleAsync(b => b.BookId == book.BookId, Ct));
        saved.EpubFileKey.Should().BeNull();
        saved.EpubFileSize.Should().BeNull();
    }

    // ---- Helpers ----

    private static string Tag() => "t" + Guid.NewGuid().ToString("N")[..10];

    private static Book Book(string title, string author = "Test Author", int year = 2020,
        BookTypeEnums type = BookTypeEnums.Paperback)
    {
        var book = TestData.Book(title, type);
        book.Author = author;
        book.PublicationYear = year;
        return book;
    }

    private Task AddBooksAsync(params Book[] books) => factory.WithDbAsync(async db =>
    {
        db.Books.AddRange(books);
        await db.SaveChangesAsync(Ct);
    });

    private async Task<Book> AddEbookWithFileAsync(string title, Action<Book>? arrange = null)
    {
        var book = Book(title, type: BookTypeEnums.EBook);
        book.EpubFileKey = $"{Guid.NewGuid():N}/book.epub";
        book.EpubFileName = "book.epub";
        book.EpubFileSize = 3;
        arrange?.Invoke(book);
        await AddBooksAsync(book);
        return book;
    }

    /// <summary>Makes the storage mock return some bytes for <paramref name="key"/>, a new stream each time.</summary>
    private byte[] StoreFile(string key)
    {
        byte[] content = [1, 2, 3];
        factory.FileStorage
            .Setup(s => s.OpenReadAsync(key, It.IsAny<CancellationToken>()))
            .ReturnsAsync(() => new MemoryStream(content));
        return content;
    }

    private static string ProgressUrl(int bookId) => $"api/Book/{bookId}/progress";

    private static Task<HttpResponseMessage> SavePlaceAsync(HttpClient client, int bookId) =>
        client.PutAsJsonAsync(ProgressUrl(bookId), new { cfi = "epubcfi(/6/4!/4/2/1:0)", fraction = 0.2 }, Ct);

    private Task<int> PlacesSavedFor(int bookId) => factory.WithDbAsync(db =>
        db.ReadingProgress.CountAsync(p => p.BookId == bookId, Ct));

    private static async Task<JsonObject> LibraryEntryAsync(HttpClient client, int bookId)
    {
        var library = await client.GetFromJsonAsync<JsonObject>("api/Library", Ct);
        return library!["result"]!.AsArray().Single(b => (int)b!["bookId"]! == bookId)!.AsObject();
    }

    private async Task<JsonNode> CatalogueAsync(HttpClient admin, string query)
    {
        var response = await admin.GetAsync($"api/Book/catalogue?{query}", Ct);
        response.StatusCode.Should().Be(HttpStatusCode.OK);
        return (await response.Content.ReadFromJsonAsync<JsonObject>(Ct))!["result"]!;
    }

    private static List<string> Titles(JsonNode page) =>
        page["items"]!.AsArray().Select(i => (string)i!["title"]!).ToList();
}
