using Microsoft.EntityFrameworkCore;
using NyriaNest.Domain.Entities;
using NyriaNest.Domain.Enums;

namespace NyriaNest.Api.Tests.TestSupport;

/// <summary>
/// Puts data straight into the API's database before a request, e.g.
/// <c>var bookId = await factory.AddBookAsync(me.Id);</c>. Set only what a test cares about.
/// </summary>
public static class DbSetup
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    /// <summary>
    /// A book of <paramref name="ownerId"/>'s, or a shared library book when null. Without a
    /// <paramref name="type"/> it follows the app's rule (ADR 0004): the shared library has
    /// e-books, owners have paperbacks. <paramref name="takenDown"/> is Lost or Removed, stored
    /// as the app stores it (TestData.TakeDown); <paramref name="setup"/> sets anything else.
    /// </summary>
    public static Task<int> AddBookAsync(this ApiFactory factory, string? ownerId = null, string title = "Test book",
        BookStatusEnum status = BookStatusEnum.Available, BookTypeEnums? type = null,
        BookStatusEnum? takenDown = null, Action<Book>? setup = null) => factory.WithDbAsync(async db =>
    {
        var book = TestData.Book(title, type ?? (ownerId == null ? BookTypeEnums.EBook : BookTypeEnums.Paperback), status);
        book.OwnerId = ownerId;
        TestData.TakeDown(book, takenDown);
        setup?.Invoke(book);
        db.Books.Add(book);
        await db.SaveChangesAsync(Ct);
        return book.BookId;
    });

    /// <summary>#136: the genres saved for a book, in no particular order.</summary>
    public static Task<List<GenreEnums>> GenresOfAsync(this ApiFactory factory, int bookId) => factory.WithDbAsync(db =>
        db.Books.Where(b => b.BookId == bookId).SelectMany(b => b.Genres).Select(g => g.Genre).ToListAsync(Ct));

    /// <summary>
    /// <paramref name="userId"/> in the book's queue since <paramref name="daysAgo"/> days ago (the queue goes
    /// by that date), expecting the book in <paramref name="availableInDays"/> days when given.
    /// </summary>
    public static Task AddReservationAsync(this ApiFactory factory, int bookId, string userId, int daysAgo = 1,
        int? availableInDays = null) => factory.WithDbAsync(async db =>
    {
        db.ReservationItems.Add(new()
        {
            BookId = bookId,
            UserId = userId,
            ReservationDate = DateTime.UtcNow.AddDays(-daysAgo),
            AvailabilityDate = availableInDays is int d ? DateTime.UtcNow.AddDays(d) : null,
        });
        await db.SaveChangesAsync(Ct);
    });

    /// <summary>
    /// A review by <paramref name="userId"/> (header "Original") of <paramref name="bookId"/>'s work, or of
    /// a new book when null. <paramref name="rating"/> is in half stars (1–10, #187); null is an old review
    /// with text and no stars. Returns the review's id.
    /// </summary>
    public static async Task<int> AddReviewAsync(this ApiFactory factory, string userId, int? rating = null,
        int? bookId = null, DateTime? createdAt = null, string? header = "Original", string? text = "Original text")
    {
        // A title of its own, so the new book doesn't share a work with every other "Test book"
        var reviewedBookId = bookId ?? await factory.AddBookAsync(title: $"Reviewed {Guid.NewGuid():N}");
        return await factory.WithDbAsync(async db =>
        {
            var workId = await db.Books.Where(b => b.BookId == reviewedBookId).Select(b => b.WorkId).SingleAsync(Ct);
            var review = new ReviewItem
            {
                UserId = userId,
                BookId = reviewedBookId,
                WorkId = workId,
                Rating = rating,
                ReviewHeader = header,
                ReviewText = text,
                CreatedAt = createdAt ?? DateTime.UtcNow,
            };
            db.ReviewItems.Add(review);
            await db.SaveChangesAsync(Ct);
            return review.Id;
        });
    }

    /// <summary>#187: the work the book belongs to.</summary>
    public static Task<int> WorkOfAsync(this ApiFactory factory, int bookId) => factory.WithDbAsync(db =>
        db.Books.Where(b => b.BookId == bookId).Select(b => b.WorkId).SingleAsync(Ct));

    /// <summary>The book on <paramref name="userId"/>'s reading list.</summary>
    public static Task AddFavoriteAsync(this ApiFactory factory, int bookId, string userId) => factory.WithDbAsync(async db =>
    {
        db.ReadingListItems.Add(new() { BookId = bookId, UserId = userId });
        await db.SaveChangesAsync(Ct);
    });

    /// <summary>
    /// <paramref name="userId"/>'s reading state for the book (#137) and their place in it, when it's an
    /// e-book (#179): one row per reader and book. <paramref name="updatedAt"/>: when it was last
    /// changed (#64), now when not given.
    /// </summary>
    public static Task AddReadingProgressAsync(this ApiFactory factory, int bookId, string userId,
        ReadingState state = ReadingState.Reading, string? cfi = null, double? fraction = null,
        DateTime? updatedAt = null) => factory.WithDbAsync(async db =>
    {
        db.ReadingProgress.Add(new()
        {
            BookId = bookId, UserId = userId, State = state, Cfi = cfi, Fraction = fraction,
            UpdatedAt = updatedAt ?? DateTime.UtcNow,
        });
        await db.SaveChangesAsync(Ct);
    });

    /// <summary>
    /// A loan of the book, lent <paramref name="lentDaysAgo"/> days ago and due <paramref name="dueInDays"/> days
    /// after that, to a member (<paramref name="borrowerId"/>) or to a name ("Someone" when neither is given).
    /// The book is marked CheckedOut. <paramref name="reportedReturned"/>: the borrower says it's back.
    /// </summary>
    public static Task AddLoanAsync(this ApiFactory factory, int bookId, string? borrowerId = null, string? borrowerName = null,
        int lentDaysAgo = 0, int dueInDays = 14, DateTime? reportedReturned = null) => factory.WithDbAsync(async db =>
    {
        var lentAt = DateTime.UtcNow.AddDays(-lentDaysAgo);
        db.CheckOutItems.Add(new CheckedOutItem
        {
            BookId = bookId,
            UserId = borrowerId,
            BorrowerName = borrowerId == null ? borrowerName ?? "Someone" : null,
            CheckOutDate = lentAt,
            ReturnDate = lentAt.AddDays(dueInDays),
            ReportedReturnedDate = reportedReturned,
        });
        (await db.Books.SingleAsync(b => b.BookId == bookId, Ct)).BookStatus = BookStatusEnum.CheckedOut;
        await db.SaveChangesAsync(Ct);
    });

    /// <summary>A book of <paramref name="ownerId"/>'s that is lent out, as <see cref="AddLoanAsync"/> lends it.</summary>
    public static async Task<int> AddLentBookAsync(this ApiFactory factory, string ownerId, string? borrowerId = null,
        string? borrowerName = null, string title = "Lent out", int lentDaysAgo = 0, int dueInDays = 14,
        DateTime? reportedReturned = null)
    {
        var bookId = await factory.AddBookAsync(ownerId, title, BookStatusEnum.CheckedOut);
        await factory.AddLoanAsync(bookId, borrowerId, borrowerName, lentDaysAgo, dueInDays, reportedReturned);
        return bookId;
    }

    /// <summary>
    /// A friendship between two users, as an accepted request leaves it (unless <paramref name="status"/>
    /// says otherwise). By default the requester shares their physical library with the addressee.
    /// </summary>
    public static Task BefriendAsync(this ApiFactory factory, User requester, User addressee, bool requesterShares = true,
        bool requesterSharesEbooks = false, bool addresseeShares = false,
        FriendshipStatus status = FriendshipStatus.Accepted) => factory.WithDbAsync(async db =>
    {
        db.Friendships.Add(new Friendship
        {
            RequesterId = requester.Id,
            AddresseeId = addressee.Id,
            Status = status,
            AcceptedAt = status == FriendshipStatus.Accepted ? DateTime.UtcNow : null,
            RequesterSharesPhysicalLibrary = requesterShares,
            RequesterSharesEbooks = requesterSharesEbooks,
            AddresseeSharesPhysicalLibrary = addresseeShares,
        });
        await db.SaveChangesAsync(Ct);
    });
}
