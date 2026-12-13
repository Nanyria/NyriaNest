using AwesomeAssertions;
using NyriaNest.Api.Tests.TestSupport;
using NyriaNest.Domain.Entities;
using NyriaNest.Domain.Enums;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;

namespace NyriaNest.Api.Tests.Api.Books;

/// <summary>
/// #85 step 2: friends' books in the Library. A friend who shares their physical library with
/// me shows their physical books, tagged with their name; a friend who shares e-books shows all
/// their e-books (#87). Only the setting that covers a kind of book counts, and only between the
/// two of us: not a pending or declined request, not the other direction, not a friend's friend.
/// The same rule (BookVisibility) decides
/// the list and a single book; favorites and reviews of friends' books are in BookVisibilityTests.
/// </summary>
public class FriendsBooksVisibilityTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private const string LibraryUrl = "api/Library";
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    // ---- #85 9b: my open request, so the popup shows "Withdraw" instead of "Ask to borrow" ----

    [Fact]
    public async Task AfterIAsk_TheBookCarriesMyRequestId()
    {
        var (client, me) = await factory.LoginAsAsync();
        var friend = await factory.CreateUserAsync();
        await factory.BefriendAsync(friend, me);
        var bookId = await factory.AddBookAsync(friend.Id, title: "Friend shares: asked for");

        (await LibraryAsync(client))[bookId].GetProperty("myRequestId").ValueKind.Should().Be(JsonValueKind.Null);

        var asked = await client.PostAsJsonAsync("api/borrow-requests", new { bookId }, Ct);
        asked.StatusCode.Should().Be(HttpStatusCode.OK, await asked.Content.ReadAsStringAsync(Ct));
        using var doc = JsonDocument.Parse(await asked.Content.ReadAsStringAsync(Ct));
        var requestId = doc.RootElement.GetProperty("result").GetProperty("id").GetInt32();

        (await LibraryAsync(client))[bookId].GetProperty("myRequestId").GetInt32().Should().Be(requestId);
    }

    [Fact]
    public async Task OnlyMyOpenRequestCounts_NotAFinishedOne_NorSomeoneElses()
    {
        var (client, me) = await factory.LoginAsAsync();
        var friend = await factory.CreateUserAsync();
        var other = await factory.CreateUserAsync();
        await factory.BefriendAsync(friend, me);
        var declinedBook = await factory.AddBookAsync(friend.Id, title: "Friend shares: declined");
        var othersBook = await factory.AddBookAsync(friend.Id, title: "Friend shares: someone else asked");
        await factory.WithDbAsync(async db =>
        {
            db.BorrowRequests.AddRange(
                new BorrowRequest { BookId = declinedBook, BorrowerId = me.Id, Status = BorrowRequestStatus.Declined,
                    RequestedAt = DateTime.UtcNow.AddDays(-3), AvailableAt = DateTime.UtcNow.AddDays(-3), AnsweredAt = DateTime.UtcNow },
                new BorrowRequest { BookId = othersBook, BorrowerId = other.Id, Status = BorrowRequestStatus.Requested,
                    RequestedAt = DateTime.UtcNow, AvailableAt = DateTime.UtcNow });
            await db.SaveChangesAsync(Ct);
        });

        var books = await LibraryAsync(client);

        books[declinedBook].GetProperty("myRequestId").ValueKind.Should().Be(JsonValueKind.Null);
        books[othersBook].GetProperty("myRequestId").ValueKind.Should().Be(JsonValueKind.Null);
    }

    // ---- #85 10a: "expected back" is when the current loan is due ----

    [Fact]
    public async Task ALentFriendsBook_ExpectedBack_IsWhenTheLoanIsDue_NotWhenTheQueueEnds()
    {
        var (client, me) = await factory.LoginAsAsync();
        var friend = await factory.CreateUserAsync();
        await factory.BefriendAsync(friend, me);
        var lent = await factory.AddBookAsync(friend.Id, title: "Friend shares: lent out");
        var free = await factory.AddBookAsync(friend.Id, title: "Friend shares: on the shelf");
        await factory.WithDbAsync(async db =>
        {
            var book = (await db.Books.FindAsync([lent], Ct))!;
            book.BookStatus = BookStatusEnum.CheckedOut;
            // As AvailabilityService leaves it with two in the queue: a month after the due date
            book.AvailabilityDate = DateTime.UtcNow.AddDays(10).AddMonths(1);
            db.CheckOutItems.Add(new CheckedOutItem
            {
                BookId = lent,
                BorrowerName = "Grandma",
                CheckOutDate = DateTime.UtcNow,
                ReturnDate = DateTime.UtcNow.AddDays(10),
            });
            await db.SaveChangesAsync(Ct);
        });

        var books = await LibraryAsync(client);

        books[lent].GetProperty("expectedBackDate").GetDateTime()
            .Should().BeCloseTo(DateTime.UtcNow.AddDays(10), TimeSpan.FromMinutes(1));
        books[free].GetProperty("expectedBackDate").ValueKind.Should().Be(JsonValueKind.Null);
    }

    // ---- The Library list ----

    [Fact]
    public async Task AFriendWhoSharesTheirPhysicalLibrary_TheirPhysicalBooksShow_WithTheirName_NotMarkedMine()
    {
        var (client, me) = await factory.LoginAsAsync();
        var friend = await factory.CreateUserAsync();
        await factory.BefriendAsync(friend, me);
        var bookId = await factory.AddBookAsync(friend.Id, title: "Friend shares: paperback");
        var ebookId = await factory.AddBookAsync(friend.Id, title: "Friend shares physical only: e-book", type: BookTypeEnums.EBook);

        var books = await LibraryAsync(client);

        books.Should().ContainKey(bookId);
        var book = books[bookId];
        book.GetProperty("isMine").GetBoolean().Should().BeFalse();
        book.GetProperty("ownerName").GetString().Should().Be(friend.UserName);
        books.Should().NotContainKey(ebookId, "sharing the physical library doesn't share e-books");
    }

    // ---- #85 9d: the owner's picture, for the avatar on friends' books ----

    [Fact]
    public async Task AFriendsBook_CarriesTheOwnersProfilePicture()
    {
        var (client, me) = await factory.LoginAsAsync();
        var friend = await factory.CreateUserAsync();
        await factory.BefriendAsync(friend, me);
        await factory.WithDbAsync(async db =>
        {
            (await db.Users.FindAsync([friend.Id], Ct))!.ProfilePictureUrl = "/assets/avatars/owl.png";
            await db.SaveChangesAsync(Ct);
        });
        var bookId = await factory.AddBookAsync(friend.Id, title: "Friend shares: with a picture");

        var books = await LibraryAsync(client);

        books[bookId].GetProperty("ownerProfilePictureUrl").GetString().Should().Be("/assets/avatars/owl.png");
    }

    [Fact]
    public async Task AFriendWithoutAPicture_AndASharedLibraryBook_HaveNoOwnerPicture()
    {
        // The page shows the default picture for a friend without one
        var (client, me) = await factory.LoginAsAsync();
        var friend = await factory.CreateUserAsync();
        await factory.BefriendAsync(friend, me);
        var friendsBook = await factory.AddBookAsync(friend.Id, title: "Friend shares: no picture");
        var sharedBook = await factory.AddBookAsync(title: "Shared library: no owner");

        var books = await LibraryAsync(client);

        books[friendsBook].GetProperty("ownerProfilePictureUrl").ValueKind.Should().Be(JsonValueKind.Null);
        books[sharedBook].GetProperty("ownerProfilePictureUrl").ValueKind.Should().Be(JsonValueKind.Null);
    }

    [Fact]
    public async Task SharingWorks_WhicheverOfUsSentTheFriendRequest()
    {
        // The setting sits on the requester's or the addressee's side of the row
        var (client, me) = await factory.LoginAsAsync();
        var friend = await factory.CreateUserAsync();
        await factory.BefriendAsync(me, friend, requesterShares: false, addresseeShares: true);
        var bookId = await factory.AddBookAsync(friend.Id, title: "Friend shares: I asked");

        var books = await LibraryAsync(client);

        books.Should().ContainKey(bookId);
    }

    [Fact]
    public async Task AFriendWhoDoesntShare_TheirBooksDontShow()
    {
        var (client, me) = await factory.LoginAsAsync();
        var friend = await factory.CreateUserAsync();
        await factory.BefriendAsync(friend, me, requesterShares: false);
        var bookId = await factory.AddBookAsync(friend.Id, title: "Friend doesn't share");
        var ebookId = await factory.AddBookAsync(friend.Id, title: "Friend doesn't share: e-book", type: BookTypeEnums.EBook);

        var books = await LibraryAsync(client);

        books.Should().NotContainKey(bookId);
        books.Should().NotContainKey(ebookId);
    }

    [Theory]
    [InlineData(FriendshipStatus.Pending)]
    [InlineData(FriendshipStatus.Declined)]
    public async Task ARequestThatIsntAccepted_SharesNothing_EvenWithTheSettingOn(FriendshipStatus status)
    {
        // The UI can't turn a setting on before accepting, but the rule mustn't rely on that
        var (client, me) = await factory.LoginAsAsync();
        var notYet = await factory.CreateUserAsync();
        await factory.BefriendAsync(notYet, me, status: status);
        var bookId = await factory.AddBookAsync(notYet.Id, title: $"Not a friend: {status}");

        var books = await LibraryAsync(client);

        books.Should().NotContainKey(bookId);
    }

    [Fact]
    public async Task SharingIsOneWay_WhatIShareDoesntShowMeTheirBooks()
    {
        var (client, me) = await factory.LoginAsAsync();
        var friend = await factory.CreateUserAsync();
        await factory.BefriendAsync(me, friend);
        var bookId = await factory.AddBookAsync(friend.Id, title: "Only I share");

        var books = await LibraryAsync(client);

        books.Should().NotContainKey(bookId);
    }

    [Fact]
    public async Task AFriendsFriend_TheirBooksDontShow()
    {
        // Erik shares with me, Anna shares with Erik: Anna's books are Erik's to see, not mine
        var (client, me) = await factory.LoginAsAsync();
        var erik = await factory.CreateUserAsync();
        var anna = await factory.CreateUserAsync();
        await factory.BefriendAsync(erik, me, requesterSharesEbooks: true);
        await factory.BefriendAsync(anna, erik, requesterSharesEbooks: true);
        var annasBook = await factory.AddBookAsync(anna.Id, title: "A friend's friend");
        var annasEbook = await factory.AddBookAsync(anna.Id, title: "A friend's friend: e-book", type: BookTypeEnums.EBook);

        var books = await LibraryAsync(client);

        books.Should().NotContainKey(annasBook);
        books.Should().NotContainKey(annasEbook);
    }

    [Fact]
    public async Task AVisitor_DoesntSeeAnyonesBooks_ThoughTheyShareWithFriends()
    {
        var me = await factory.CreateUserAsync();
        var friend = await factory.CreateUserAsync();
        await factory.BefriendAsync(friend, me);
        var bookId = await factory.AddBookAsync(friend.Id, title: "Friends only, not visitors");
        using var visitor = factory.CreateClient();

        var books = await LibraryAsync(visitor);

        books.Should().NotContainKey(bookId);
    }

    [Theory]
    [InlineData(BookStatusEnum.Lost)]
    [InlineData(BookStatusEnum.Removed)]
    public async Task AFriendsBookAnAdminTookDown_DoesntShow(BookStatusEnum adminStatus)
    {
        var (client, me) = await factory.LoginAsAsync();
        var friend = await factory.CreateUserAsync();
        await factory.BefriendAsync(friend, me);
        var bookId = await factory.AddBookAsync(friend.Id, title: $"Friend's book, {adminStatus}", takenDown: adminStatus);

        var books = await LibraryAsync(client);

        books.Should().NotContainKey(bookId);
    }

    // #134: the friend marks their own book lost, so it's gone from my Library; found again, it's back
    [Fact]
    public async Task AFriendsBookTheyMarkedLost_DoesntShow_UntilTheyFindItAgain()
    {
        var (client, me) = await factory.LoginAsAsync();
        var (friendClient, friend) = await factory.LoginAsAsync();
        await factory.BefriendAsync(friend, me);
        var bookId = await factory.AddBookAsync(friend.Id, title: "Friend's book, lost for a while");
        (await LibraryAsync(client)).Should().ContainKey(bookId);

        (await friendClient.PostAsync($"api/my/books/{bookId}/lost", null, Ct)).StatusCode.Should().Be(HttpStatusCode.OK);

        (await LibraryAsync(client)).Should().NotContainKey(bookId);

        (await friendClient.PostAsync($"api/my/books/{bookId}/found", null, Ct)).StatusCode.Should().Be(HttpStatusCode.OK);

        (await LibraryAsync(client)).Should().ContainKey(bookId);
    }

    [Fact]
    public async Task AFriendWhoSharesEbooks_AllTheirEbooksShow_ButNotTheirPhysicalBooks()
    {
        // #87: no per-book setting; sharing e-books with me shares every one of them.
        // I can read them in the app but not download them (Ebooks:ReadersCanDownload is off here).
        var (client, me) = await factory.LoginAsAsync();
        var friend = await factory.CreateUserAsync();
        await factory.BefriendAsync(friend, me, requesterShares: false, requesterSharesEbooks: true);
        var first = await factory.AddBookAsync(friend.Id, title: "Friend's e-book 1", type: BookTypeEnums.EBook,
            setup: b => b.EpubFileKey = $"{Guid.NewGuid():N}/book.epub");
        var second = await factory.AddBookAsync(friend.Id, title: "Friend's e-book 2", type: BookTypeEnums.EBook);
        var paperback = await factory.AddBookAsync(friend.Id, title: "Friend shares e-books only: paperback");

        var books = await LibraryAsync(client);

        books.Should().ContainKey(first).And.ContainKey(second);
        books.Should().NotContainKey(paperback);
        books[first].GetProperty("ownerName").GetString().Should().Be(friend.UserName);
        books[first].GetProperty("canRead").GetBoolean().Should().BeTrue();
        books[first].GetProperty("canDownload").GetBoolean().Should().BeFalse();
        books[second].GetProperty("canRead").GetBoolean().Should().BeFalse("there's no file to read yet");
    }

    [Theory]
    [InlineData(BookTypeEnums.Audiobook)]
    [InlineData(BookTypeEnums.Undefined)]
    public async Task OnlyPaperbacksAndHardcovers_ArePhysical_SoOtherTypesDontShow(BookTypeEnums type)
    {
        // Own books can't be audiobooks (BookService), but the rule mustn't rely on that:
        // an audiobook isn't physical, isn't an e-book, and an unknown type is neither
        var (client, me) = await factory.LoginAsAsync();
        var friend = await factory.CreateUserAsync();
        await factory.BefriendAsync(friend, me, requesterSharesEbooks: true); // and the physical library
        var bookId = await factory.AddBookAsync(friend.Id, title: $"Friend's {type}", type: type);

        var books = await LibraryAsync(client);

        books.Should().NotContainKey(bookId);
    }

    [Theory]
    [InlineData(BookTypeEnums.Paperback)]
    [InlineData(BookTypeEnums.Hardcover)]
    public async Task PaperbacksAndHardcovers_Show(BookTypeEnums type)
    {
        var (client, me) = await factory.LoginAsAsync();
        var friend = await factory.CreateUserAsync();
        await factory.BefriendAsync(friend, me);
        var bookId = await factory.AddBookAsync(friend.Id, title: $"Friend's {type}", type: type);

        var books = await LibraryAsync(client);

        books.Should().ContainKey(bookId);
    }

    // ---- Helpers ----

    // Every book in the list, by id
    private static async Task<Dictionary<int, JsonElement>> LibraryAsync(HttpClient client)
    {
        var response = await client.GetAsync(LibraryUrl, Ct);
        response.StatusCode.Should().Be(HttpStatusCode.OK);
        var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync(Ct));
        return doc.RootElement.GetProperty("result").EnumerateArray().ToDictionary(
            b => b.GetProperty("bookId").GetInt32(),
            b => b.Clone());
    }
}
