using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using NyriaNest.Application.Common;
using NyriaNest.Application.Interfaces;
using NyriaNest.Application.Loans;
using NyriaNest.Application.Notifications;
using NyriaNest.Domain.Entities;
using NyriaNest.Domain.Enums;
using NyriaNest.Domain.Rules;

namespace NyriaNest.Application.Accounts
{
    public interface IAccountDeletionService
    {
        // The caller has checked who may delete whom (an admin) or the password (the user)
        Task<IdentityOutcome> DeleteAsync(User user, CancellationToken ct = default);
    }

    /// <summary>
    /// Deleting an account, by the user themselves or by an admin (#90): one way, so both do the same.
    /// The account is anonymised, not removed (#78): the row stays as "Deleted user" (DeletedUsers),
    /// so other people's history, their finished requests and books' ratings still make sense.
    /// Whatever only mattered to the user goes: their own books, friendships, open requests, place
    /// in queues, notifications, reading list, review texts and files.
    /// </summary>
    public class AccountDeletionService : IAccountDeletionService
    {
        private readonly IAppDbContext _dbContext;
        private readonly IIdentityService _identity;
        private readonly IAvailabilityService _availability;
        private readonly INotificationService _notifications;
        private readonly IProfilePictureService _pictures;
        private readonly IFileStorage _fileStorage;
        private readonly TimeProvider _clock;
        private readonly ILogger<AccountDeletionService> _logger;

        public AccountDeletionService(IAppDbContext dbContext, IIdentityService identity, IAvailabilityService availability,
            INotificationService notifications, IProfilePictureService pictures, IFileStorage fileStorage, TimeProvider clock, ILogger<AccountDeletionService> logger)
        {
            _dbContext = dbContext;
            _identity = identity;
            _availability = availability;
            _notifications = notifications;
            _pictures = pictures;
            _fileStorage = fileStorage;
            _clock = clock;
            _logger = logger;
        }

        public async Task<IdentityOutcome> DeleteAsync(User user, CancellationToken ct = default)
        {
            var userId = user.Id;
            var pictureUrl = user.ProfilePictureUrl;

            // Disposing the transaction without a commit rolls everything back
            await using var transaction = await _dbContext.BeginTransactionAsync(ct);

            var ownBooks = await RemoveOwnBooksAsync(userId, ct);
            await LeaveOtherPeoplesBooksAsync(userId, ct);

            _dbContext.Friendships.RemoveRange(await _dbContext.Friendships
                .Where(f => f.RequesterId == userId || f.AddresseeId == userId)
                .ToListAsync(ct));

            // Open requests go; finished ones stay in the owner's history, as "Deleted user"
            _dbContext.BorrowRequests.RemoveRange(await _dbContext.BorrowRequests
                .Where(r => r.BorrowerId == userId
                    && (r.Status == BorrowRequestStatus.Requested || r.Status == BorrowRequestStatus.Queued))
                .ToListAsync(ct));

            await ClearReviewsAsync(userId, ct);
            await ReplaceNameInStoredTextsAsync(user, ct); // before the user name changes

            _dbContext.NotificationItems.RemoveRange(await _dbContext.NotificationItems
                .Where(n => n.UserId == userId).ToListAsync(ct));
            _dbContext.ReadingListItems.RemoveRange(await _dbContext.ReadingListItems
                .Where(r => r.UserId == userId).ToListAsync(ct));
            // #137, #179: my reading state and my place in e-books (the user link is Restrict, so on purpose)
            _dbContext.ReadingProgress.RemoveRange(await _dbContext.ReadingProgress
                .Where(p => p.UserId == userId).ToListAsync(ct));

            // The personal fields; IIdentityService clears the login, email and roles and saves
            user.FirstName = "";
            user.LastName = "";
            user.Bio = null;
            user.ProfilePictureUrl = null;
            user.Role = "";
            user.DeletedAt = _clock.GetUtcNow().UtcDateTime;
            var outcome = await _identity.AnonymiseAsync(user);
            if (!outcome.Succeeded)
                return outcome;

            await _dbContext.SaveChangesAsync(ct);
            await transaction.CommitAsync(ct);

            // Files only after the commit, so a rollback never leaves rows pointing at missing files
            await DeleteFileAsync(() => _pictures.DeleteUploadAsync(pictureUrl), pictureUrl);
            foreach (var key in ownBooks.SelectMany(b => new[] { b.EpubFileKey, b.CoverImageKey }).OfType<string>())
                await DeleteFileAsync(() => _fileStorage.DeleteAsync(key), key);

            return IdentityOutcome.Success;
        }

        // A private shelf means nothing without its owner, and the borrower names on it are
        // personal data (#83). Everyone with a current interaction is told first (#75): the friend
        // who has the book, the queue, open requests and favourites. Loans and reservations are
        // Restrict, so they go first; requests, history, reviews and favourites go with the book by cascade.
        private async Task<List<Book>> RemoveOwnBooksAsync(string userId, CancellationToken ct)
        {
            var ownBooks = await _dbContext.Books
                .Include(b => b.CheckedOutBy)
                .Include(b => b.Reservations)
                .Where(b => b.OwnerId == userId)
                .ToListAsync(ct);

            foreach (var book in ownBooks)
            {
                await _notifications.NotifyBookRemovedAsync(book, BookRemovedReason.AccountDeleted);
                if (book.CheckedOutBy is { } loan)
                    _dbContext.CheckOutItems.Remove(loan);
                _dbContext.ReservationItems.RemoveRange(book.Reservations);
            }
            _dbContext.Books.RemoveRange(ownBooks);
            return ownBooks;
        }

        // A book the user has (a friend's, or from the shared library) is theirs no more, and
        // they leave every queue. Each book's status and queue dates are worked out again, as
        // after a return or a cancel: keeping the old status left it Reserved with an empty queue (#118).
        private async Task LeaveOtherPeoplesBooksAsync(string userId, CancellationToken ct)
        {
            var books = await _dbContext.Books
                .Include(b => b.Reservations)
                .Include(b => b.CheckedOutBy)
                .Where(b => b.OwnerId == null || b.OwnerId != userId)
                .Where(b => b.Reservations.Any(r => r.UserId == userId)
                    || (b.CheckedOutBy != null && b.CheckedOutBy.UserId == userId))
                .ToListAsync(ct);

            foreach (var book in books)
            {
                foreach (var reservation in book.Reservations.Where(r => r.UserId == userId).ToList())
                {
                    book.Reservations.Remove(reservation);
                    _dbContext.ReservationItems.Remove(reservation);
                }
                if (book.CheckedOutBy is { } loan && loan.UserId == userId)
                {
                    _dbContext.CheckOutItems.Remove(loan);
                    book.CheckedOutBy = null;
                    _notifications.NotifyOwnerOfDeletedBorrower(book); // nobody is left to confirm the return
                }

                _availability.RecalculateAvailabilityDates(book);
                _availability.RecalculateBookStatus(book);
            }
        }

        // The header and text are personal writing, so they go; the rating stays, so books'
        // averages don't change. A review without a rating has nothing left and goes. Reviews
        // of the user's own books already go with those books.
        private async Task ClearReviewsAsync(string userId, CancellationToken ct)
        {
            var reviews = await _dbContext.ReviewItems
                .Include(r => r.RatingItem)
                .Where(r => r.UserId == userId && (r.Book.OwnerId == null || r.Book.OwnerId != userId))
                .ToListAsync(ct);

            foreach (var review in reviews)
            {
                if (review.RatingItem == null)
                {
                    _dbContext.ReviewItems.Remove(review);
                    continue;
                }
                review.ReviewHeader = null;
                review.ReviewText = null;
            }
        }

        // Notifications and history notes are stored as text, some with the user's name in them
        // ("Anna asks to borrow …", "Book reserved by Anna"). The user's own notifications are
        // deleted anyway, and so is the history of their own books.
        private async Task ReplaceNameInStoredTextsAsync(User user, CancellationToken ct)
        {
            var userId = user.Id;
            var name = user.UserName;
            if (string.IsNullOrEmpty(name)) return;

            // Contains finds the candidates in SQL; ReplaceName decides, on the whole name only
            var notifications = await _dbContext.NotificationItems
                .Where(n => n.UserId != userId && n.Message.Contains(name))
                .ToListAsync(ct);
            foreach (var notification in notifications)
                notification.Message = DeletedUsers.ReplaceName(notification.Message, name);

            var history = await _dbContext.StatusHistoryItems
                .Where(h => h.Notes != null && h.Notes.Contains(name)
                    && (h.Book.OwnerId == null || h.Book.OwnerId != userId))
                .ToListAsync(ct);
            foreach (var item in history)
                item.Notes = DeletedUsers.ReplaceName(item.Notes!, name);
        }

        // The account is already deleted; a leftover file is harmless, so log instead of failing
        private async Task DeleteFileAsync(Func<Task> delete, string? key)
        {
            if (key is null) return;
            try
            {
                await delete();
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "Could not delete file {Key} of a deleted account.", key);
            }
        }
    }
}
