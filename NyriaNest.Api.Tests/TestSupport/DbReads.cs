using Microsoft.EntityFrameworkCore;
using NyriaNest.Domain.Entities;
using NyriaNest.Domain.Enums;

namespace NyriaNest.Api.Tests.TestSupport;

/// <summary>
/// Reads what a request saved, straight from the API's database, e.g. <c>await factory.HistoryOf(bookId)</c>.
/// Each read uses its own fresh AppDbContext, so it always sees what is stored now.
/// </summary>
public static class DbReads
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    public static Task<BookStatusEnum> BookStatusOf(this ApiFactory factory, int bookId) => factory.WithDbAsync(db =>
        db.Books.Where(b => b.BookId == bookId).Select(b => b.BookStatus).SingleAsync(Ct));

    /// <summary>The book's one loan; fails if it has none.</summary>
    public static Task<CheckedOutItem> LoanOf(this ApiFactory factory, int bookId) => factory.WithDbAsync(db =>
        db.CheckOutItems.AsNoTracking().SingleAsync(l => l.BookId == bookId, Ct));

    /// <summary>The book's loan, or null when it isn't lent out.</summary>
    public static Task<CheckedOutItem?> LoanOrNullOf(this ApiFactory factory, int bookId) => factory.WithDbAsync(db =>
        db.CheckOutItems.AsNoTracking().SingleOrDefaultAsync(l => l.BookId == bookId, Ct));

    public static Task<int> LoanCountOf(this ApiFactory factory, int bookId) => factory.WithDbAsync(db =>
        db.CheckOutItems.CountAsync(l => l.BookId == bookId, Ct));

    /// <summary>The book's reservations, or only <paramref name="userId"/>'s when given.</summary>
    public static Task<int> ReservationCountOf(this ApiFactory factory, int bookId, string? userId = null) => factory.WithDbAsync(db =>
        db.ReservationItems.CountAsync(r => r.BookId == bookId && (userId == null || r.UserId == userId), Ct));

    public static Task<List<StatusHistoryItem>> HistoryOf(this ApiFactory factory, int bookId) => factory.WithDbAsync(db =>
        db.StatusHistoryItems.AsNoTracking().Where(h => h.BookId == bookId).ToListAsync(Ct));

    /// <summary>The user's notifications, or only those about <paramref name="bookId"/> when given.</summary>
    public static Task<List<NotificationItem>> NotificationsOf(this ApiFactory factory, string userId, int? bookId = null) =>
        factory.WithDbAsync(db => db.NotificationItems.AsNoTracking()
            .Where(n => n.UserId == userId && (bookId == null || n.BookId == bookId))
            .ToListAsync(Ct));

    /// <summary>The text of the user's notifications.</summary>
    public static Task<List<string>> MessagesOf(this ApiFactory factory, string userId) => factory.WithDbAsync(db =>
        db.NotificationItems.Where(n => n.UserId == userId).Select(n => n.Message).ToListAsync(Ct));

    /// <summary>How many accounts have <paramref name="email"/>.</summary>
    public static Task<int> AccountsWithEmail(this ApiFactory factory, string email) => factory.WithDbAsync(db =>
        db.Users.CountAsync(u => u.Email == email, Ct));
}
