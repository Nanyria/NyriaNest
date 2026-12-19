using Microsoft.EntityFrameworkCore;
using NyriaNest.Application.Common;
using NyriaNest.Application.DTOs.Notifications;
using NyriaNest.Application.Interfaces;
using NyriaNest.Domain.Entities;
using NyriaNest.Domain.Enums;
using NyriaNest.Domain.Rules;
using System.Linq.Expressions;
using System.Net;

namespace NyriaNest.Application.Notifications
{
    public interface INotificationService
    {
        /// <summary>
        /// Adds one notification for each person the removal affects. Doesn't save:
        /// the caller saves it together with the removal, so both happen or neither does.
        /// </summary>
        Task NotifyBookRemovedAsync(Book book, BookRemovedReason reason, string? details = null);

        /// <summary>
        /// Tells the owner that an admin marked their book as lent to someone, and why (#83).
        /// Doesn't save: the caller saves it together with the loan.
        /// </summary>
        void NotifyOwnerOfAdminLend(Book book, string? borrowerId, string borrower, string reason);

        /// <summary>Tells the owner that an admin marked their book as returned, and why (#83). Doesn't save.</summary>
        void NotifyOwnerOfAdminReturn(Book book, string? borrowerId, string borrower, string reason);

        /// <summary>
        /// An admin marked the book Lost or Removed, which counts as removing it for readers (#83):
        /// everyone with a reservation or a favorite gets the same message as for a delete. With an
        /// <paramref name="ownerReason"/> (the book is someone else's) the owner is told too, and why.
        /// Doesn't save: call it before the reservations and favorites are removed, and save together.
        /// </summary>
        Task NotifyBookTakenDownAsync(Book book, BookStatusEnum status, string? ownerReason);

        /// <summary>
        /// The owner marked their book lost (#134): everyone with a current interaction is told once,
        /// the owner excluded, saying what happened. Doesn't save.
        /// </summary>
        Task NotifyBookMarkedLostAsync(Book book);

        /// <summary>Tells the owner that an admin restored their book, and why (#83). Doesn't save.</summary>
        void NotifyOwnerOfAdminRestore(Book book, string reason);

        /// <summary>Tells the owner that an admin edited their book, and why (#93). Doesn't save.</summary>
        void NotifyOwnerOfAdminEdit(Book book, string reason);

        /// <summary>Tells the owner that the friend who had their book deleted their account, so the loan ended (#90). Doesn't save.</summary>
        void NotifyOwnerOfDeletedBorrower(Book book);

        /// <summary>Tells someone they got a friend request (#84). Doesn't save.</summary>
        void NotifyFriendRequestReceived(string addresseeId, string requesterId, string requesterUserName);

        /// <summary>Tells the requester their friend request was accepted, and that nothing is shared yet (#84). Doesn't save.</summary>
        void NotifyFriendRequestAccepted(string requesterId, string accepterId, string accepterUserName);

        /// <summary>Tells the owner a friend asks to borrow their book (#85). Doesn't save.</summary>
        void NotifyBorrowRequested(Book book, string borrowerId, string borrowerUserName);

        /// <summary>Tells the friend the owner lent them the book, and when it's due (#85). Doesn't save.</summary>
        void NotifyBorrowRequestAccepted(string borrowerId, Book book, string ownerUserName, DateTime dueDate);

        /// <summary>Tells the friend the owner said no (#85). Doesn't save.</summary>
        void NotifyBorrowRequestDeclined(string borrowerId, Book book, string ownerUserName);

        /// <summary>Tells the friend the book went to someone else and their request stays open (#85; underneath it's queued). Doesn't save.</summary>
        void NotifyBorrowRequestQueued(string borrowerId, Book book, string ownerUserName);

        /// <summary>Tells a friend who asked while it was lent that the book is back: their request is open again and the owner chooses (#85). Doesn't save.</summary>
        void NotifyQueueTurn(string borrowerId, Book book, string ownerUserName);

        /// <summary>Tells the owner their book's queue opened, naming everyone waiting (#85). Doesn't save.</summary>
        void NotifyQueueOpened(Book book, IReadOnlyList<string> waitingUserNames);

        /// <summary>Tells the owner a friend says they returned the book, and when; the owner confirms (#85). Doesn't save.</summary>
        void NotifyReturnReported(Book book, string? borrowerId, string borrowerUserName, DateOnly returnedOn);

        /// <summary>Tells the friend the owner confirmed the book is back (#85). Doesn't save.</summary>
        void NotifyReturnConfirmed(string borrowerId, Book book, string ownerUserName);

        /// <summary>Reminds the owner a friend is still waiting for an answer (#85, the daily job). Doesn't save.</summary>
        void NotifyRequestReminder(Book book, string borrowerId, string borrowerUserName);

        /// <summary>Tells the friend their request expired unanswered, and that they can ask again (#85, the daily job). Doesn't save.</summary>
        void NotifyRequestExpired(string borrowerId, Book book, string ownerUserName);

        /// <summary>Reminds the owner to confirm a return a friend reported (#85, the daily job). Doesn't save.</summary>
        void NotifyReturnReminder(Book book, string? borrowerId, string borrowerUserName);

        /// <summary>Tells the friend an admin cancelled their request, and why (#85, support). Doesn't save.</summary>
        void NotifyRequestCancelledByAdmin(string borrowerId, Book book, string reason);

        /// <summary>
        /// An admin removed the author's review, with a reason (#50). The title is the work's, so the author
        /// is told also when the reviewed copy is gone (#190). Needs review.Work loaded. Doesn't save.
        /// </summary>
        void NotifyReviewRemovedByAdmin(ReviewItem review, string reason);

        /// <summary>Tells the owner an admin cancelled a friend's request for their book, and why (#85, support). Doesn't save.</summary>
        void NotifyOwnerOfAdminRequestCancel(Book book, string borrowerId, string borrowerUserName, string reason);

        /// <summary>Tells the friend who has the book that its due date changed, and who changed it: the owner's name, or "An admin" (#133). Doesn't save.</summary>
        void NotifyLoanDueDateChanged(string borrowerId, Book book, string? changedById, string changedBy, DateOnly dueDate);

        /// <summary>Reminds the friend who has the book that it's due back soon (#133, the daily job). Doesn't save.</summary>
        void NotifyLoanDueSoon(string borrowerId, Book book, string ownerUserName, DateOnly dueDate);

        /// <summary>Tells the owner their lent book is past its due date (#133, the daily job). Doesn't save.</summary>
        void NotifyLoanOverdue(Book book, string? borrowerId, string borrower, DateOnly dueDate);

        /// <summary>Tells the owner an admin changed the due date of their lent book, and why (#133). Doesn't save.</summary>
        void NotifyOwnerOfAdminDueDateChange(Book book, string? borrowerId, string borrower, DateOnly dueDate, string reason);

        /// <summary>Tells the owner the friend who has the book asks to extend the loan (#149). Doesn't save.</summary>
        void NotifyExtensionRequested(Book book, string? borrowerId, string borrowerUserName, DateOnly dueDate);

        /// <summary>Tells the friend their request to extend the loan was approved: the book is now due on dueDate (#149).
        /// answeredBy is the owner's name or "An admin". Doesn't save.</summary>
        void NotifyExtensionApproved(string borrowerId, Book book, string? answeredById, string answeredBy, DateOnly dueDate);

        /// <summary>Tells the friend their request to extend the loan was declined: it's still due on dueDate (#149). Doesn't save.</summary>
        void NotifyExtensionDeclined(string borrowerId, Book book, string? answeredById, string answeredBy, DateOnly dueDate);

        /// <summary>Tells the owner an admin declined a friend's request to extend the loan of their book, and why (#149). Doesn't save.</summary>
        void NotifyOwnerOfAdminExtensionDecline(Book book, string? borrowerId, string borrowerUserName, string reason);

        /// <summary>Tells a friend their requests for the owner's books were cancelled, once (#85), unless
        /// they turned it off (#189). Doesn't save.</summary>
        Task NotifySharingEndedAsync(string friendId, string ownerId, string ownerUserName);

        /// <summary>
        /// Tells the owner's accepted friends who can see this new book of theirs, and turned this on
        /// (#189): physical books need "physical books" shared, e-books "e-books"; audiobooks aren't
        /// shared. Doesn't save.
        /// </summary>
        Task NotifyFriendAddedBookAsync(int bookId);

        /// <summary>
        /// Tells each accepted friend of the reviewer who owns a copy of the reviewed work, apart from
        /// lost and removed ones, once, on their lowest copy (#189). Not those who turned it off.
        /// Doesn't save. The review must be saved already: the notification keeps its id.
        /// </summary>
        Task NotifyFriendReviewedAsync(ReviewItem review, string reviewerUserName);

        /// <summary>The types the user can turn off, each with whether it's on (#189).</summary>
        Task<APIResponse<List<NotificationSettingDto>>> GetSettingsAsync(string userId);

        /// <summary>Turns one type on or off for the user (#189). A type that can't be turned off is a 400.</summary>
        Task<APIResponse<NotificationSettingDto>> SetSettingAsync(string userId, NotificationType type, bool enabled);

        /// <summary>The user's notifications, newest first, one page at a time; optionally unread only.</summary>
        Task<APIResponse<PagedResult<NotificationItemDto>>> GetMyNotificationsAsync(string userId, bool unreadOnly, int page, int pageSize);

        /// <summary>How many unread notifications the user has, for the bell.</summary>
        Task<APIResponse<int>> GetUnreadCountAsync(string userId);

        /// <summary>Marks one of the user's notifications as read. Someone else's is treated as not found.</summary>
        Task<APIResponse<NotificationItemDto>> MarkAsReadAsync(string userId, int notificationId);

        /// <summary>Marks all the user's notifications as read and returns how many changed.</summary>
        Task<APIResponse<int>> MarkAllAsReadAsync(string userId);
    }

    public class NotificationService : INotificationService
    {
        private const int MaxPageSize = 50;

        // One mapping, used both inside database queries and on a loaded entity
        private static readonly Expression<Func<NotificationItem, NotificationItemDto>> ToDtoExpression = n => new NotificationItemDto
        {
            Id = n.Id,
            UserId = n.UserId,
            Message = n.Message,
            IsRead = n.IsRead,
            CreatedAt = n.CreatedAt,
            Type = n.Type,
            BookId = n.BookId,
            BookTitle = n.Book == null ? null : n.Book.Title,
            // As DeletedUsers.NameOf, written out so it runs inside the query
            RelatedUserName = n.RelatedUser == null ? null
                : n.RelatedUser.DeletedAt == null ? n.RelatedUser.UserName : DeletedUsers.DisplayName,
            ReviewId = n.ReviewId,
        };
        private static readonly Func<NotificationItem, NotificationItemDto> ToDto = ToDtoExpression.Compile();

        private readonly IAppDbContext _dbContext;

        public NotificationService(IAppDbContext dbContext)
        {
            _dbContext = dbContext;
        }

        public async Task NotifyBookRemovedAsync(Book book, BookRemovedReason reason, string? details = null)
        {
            // The owner gets their own message, with the admin's reason, and is never one of the others
            if (reason == BookRemovedReason.DeletedByAdminFromOwner && book.OwnerId is not null)
                AddRemovedNotification(book.OwnerId, $"An admin removed your book \"{book.Title}\". Reason: {details}");

            await NotifyOthersAsync(book, WhatHappenedTo(book.Title, reason));
        }

        public async Task NotifyBookTakenDownAsync(Book book, BookStatusEnum status, string? ownerReason)
        {
            if (ownerReason is not null)
                NotifyOwner(book, $"An admin marked your book \"{book.Title}\" as {status.ToString().ToLowerInvariant()}. Reason: {ownerReason}",
                    NotificationType.BookStatusChangedByAdmin);

            // Lost says what happened (#134); Removed tells readers exactly what a delete would
            if (status == BookStatusEnum.Lost)
            {
                await NotifyOthersAsync(book, $"\"{book.Title}\" was marked as lost");
                return;
            }
            var sameAsDelete = book.OwnerId is null ? BookRemovedReason.RemovedFromSharedLibrary : BookRemovedReason.DeletedByAdminFromOwner;
            await NotifyOthersAsync(book, WhatHappenedTo(book.Title, sameAsDelete));
        }

        public Task NotifyBookMarkedLostAsync(Book book) =>
            NotifyOthersAsync(book, $"\"{book.Title}\" was marked as lost by its owner");

        public void NotifyOwnerOfAdminRestore(Book book, string reason) =>
            NotifyOwner(book, $"An admin restored your book \"{book.Title}\". Reason: {reason}", NotificationType.BookStatusChangedByAdmin);

        public void NotifyOwnerOfAdminEdit(Book book, string reason) =>
            NotifyOwner(book, $"An admin edited your book \"{book.Title}\". Reason: {reason}", NotificationType.BookEditedByAdmin);

        public void NotifyOwnerOfDeletedBorrower(Book book) =>
            NotifyOwner(book, $"The friend who had \"{book.Title}\" deleted their account, so the loan was ended.",
                NotificationType.LoanEndedAccountDeleted);

        /// <summary>One message to each person with a current interaction with the book, the owner excluded.</summary>
        private async Task NotifyOthersAsync(Book book, string whatHappened)
        {
            // Everyone with a current interaction (#83): a reservation or a favorite, and since #85 a
            // friend who has the book and an open request. Past reviews, ratings and finished requests
            // don't count. Reading-list entries and requests go with the book, so they're read before the delete.
            var borrower = book.CheckedOutBy?.UserId; // a friend's loan; a loan to a name has no user
            var reservers = book.Reservations.Select(r => r.UserId).ToHashSet();
            var requesters = (await _dbContext.BorrowRequests
                .Where(r => r.BookId == book.BookId && r.Status == BorrowRequestStatus.Requested)
                .Select(r => r.BorrowerId)
                .ToListAsync()).ToHashSet();
            var favoriters = await _dbContext.ReadingListItems
                .Where(f => f.BookId == book.BookId)
                .Select(f => f.UserId)
                .ToListAsync();

            // A set: one person can be in several of these. One message each.
            var others = (borrower is null ? Enumerable.Empty<string>() : [borrower])
                .Union(reservers).Union(requesters).Union(favoriters)
                .Where(userId => userId != book.OwnerId);
            foreach (var userId in others)
            {
                // The biggest loss is the one that's named: the loan, the place waiting, the request, the
                // favorite. To a reader, asking for a lent book is a request too (#85 10j): the shared
                // library is e-books only and never reserved, so a reservation is a friend's request.
                var consequence = userId == borrower ? "so your loan was cancelled."
                    : reservers.Contains(userId) ? "so your request was cancelled."
                    : requesters.Contains(userId) ? "so your request to borrow it was cancelled."
                    : "so it was removed from your reading list.";
                AddRemovedNotification(userId, $"{whatHappened}, {consequence}");
            }
        }

        private void AddRemovedNotification(string userId, string message) =>
            _dbContext.NotificationItems.Add(new NotificationItem
            {
                UserId = userId,
                Message = message,
            });

        public void NotifyOwnerOfAdminLend(Book book, string? borrowerId, string borrower, string reason) =>
            NotifyOwner(book, $"An admin marked your book \"{book.Title}\" as lent to {borrower}. Reason: {reason}",
                NotificationType.BookLoanChangedByAdmin, borrowerId);

        public void NotifyOwnerOfAdminReturn(Book book, string? borrowerId, string borrower, string reason) =>
            NotifyOwner(book, $"An admin marked your book \"{book.Title}\" as returned by {borrower}. Reason: {reason}",
                NotificationType.BookLoanChangedByAdmin, borrowerId);

        // Both friend notifications name the other person (#144), so they link to their page
        public void NotifyFriendRequestReceived(string addresseeId, string requesterId, string requesterUserName) =>
            _dbContext.NotificationItems.Add(new NotificationItem
            {
                UserId = addresseeId,
                Message = $"{requesterUserName} sent you a friend request. You can answer it in Friends.",
                Type = NotificationType.FriendRequestReceived,
                RelatedUserId = requesterId,
            });

        // Accepting shares nothing by itself (ADR 0005), so the requester is asked whether they want to
        public void NotifyFriendRequestAccepted(string requesterId, string accepterId, string accepterUserName) =>
            _dbContext.NotificationItems.Add(new NotificationItem
            {
                UserId = requesterId,
                Message = $"{accepterUserName} accepted your friend request. Do you want to share your library or e-books with {accepterUserName}? You can turn it on in Friends.",
                Type = NotificationType.FriendRequestAccepted,
                RelatedUserId = accepterId,
            });

        // ---- Borrow requests (#85). Each points at the book. ----

        public void NotifyBorrowRequested(Book book, string borrowerId, string borrowerUserName) =>
            NotifyOwner(book, $"{borrowerUserName} asks to borrow \"{book.Title}\". You can answer in My books.",
                NotificationType.LoanRequested, borrowerId);

        public void NotifyBorrowRequestAccepted(string borrowerId, Book book, string ownerUserName, DateTime dueDate) =>
            AddBookNotification(borrowerId, book,
                $"{ownerUserName} lent you \"{book.Title}\". It's due back on {dueDate:yyyy-MM-dd}.",
                NotificationType.LoanRequestAccepted, book.OwnerId);

        public void NotifyBorrowRequestDeclined(string borrowerId, Book book, string ownerUserName) =>
            AddBookNotification(borrowerId, book,
                $"{ownerUserName} can't lend you \"{book.Title}\" this time.",
                NotificationType.LoanRequestAnswered, book.OwnerId);

        public void NotifyBorrowRequestQueued(string borrowerId, Book book, string ownerUserName) =>
            AddBookNotification(borrowerId, book,
                $"{ownerUserName} lent \"{book.Title}\" to someone else. Your request stays open.",
                NotificationType.LoanRequestQueued, book.OwnerId);

        public void NotifyQueueTurn(string borrowerId, Book book, string ownerUserName) =>
            AddBookNotification(borrowerId, book,
                $"\"{book.Title}\" is back. Your request is open and {ownerUserName} has been notified.",
                NotificationType.ReservationAvailable, book.OwnerId);

        public void NotifyQueueOpened(Book book, IReadOnlyList<string> waitingUserNames) =>
            NotifyOwner(book, waitingUserNames.Count == 1
                    ? $"\"{book.Title}\" is back, and {waitingUserNames[0]} is waiting to borrow it. You can answer in My books."
                    : $"\"{book.Title}\" is back, and {waitingUserNames.Count} friends are waiting to borrow it: {string.Join(", ", waitingUserNames)}. You can choose in My books.",
                NotificationType.LoanRequested);

        public void NotifyReturnReported(Book book, string? borrowerId, string borrowerUserName, DateOnly returnedOn) =>
            NotifyOwner(book, $"{borrowerUserName} says they returned \"{book.Title}\" on {returnedOn:yyyy-MM-dd}. Confirm it in My books once you have it.",
                NotificationType.ReturnMarked, borrowerId);

        public void NotifyReturnConfirmed(string borrowerId, Book book, string ownerUserName) =>
            AddBookNotification(borrowerId, book,
                $"{ownerUserName} confirmed that \"{book.Title}\" is back. Thanks for returning it!",
                NotificationType.ReturnConfirmed, book.OwnerId);

        public void NotifyRequestReminder(Book book, string borrowerId, string borrowerUserName) =>
            NotifyOwner(book, $"{borrowerUserName} is still waiting to borrow \"{book.Title}\". You can answer in My books.",
                NotificationType.LoanRequested, borrowerId);

        public void NotifyRequestExpired(string borrowerId, Book book, string ownerUserName) =>
            AddBookNotification(borrowerId, book,
                $"Your request to borrow \"{book.Title}\" expired because {ownerUserName} didn't answer. You can ask again.",
                NotificationType.LoanRequestAnswered, book.OwnerId);

        public void NotifyReturnReminder(Book book, string? borrowerId, string borrowerUserName) =>
            NotifyOwner(book, $"{borrowerUserName} said they returned \"{book.Title}\". Please confirm it in My books once you have it.",
                NotificationType.ReturnMarked, borrowerId);

        public void NotifyRequestCancelledByAdmin(string borrowerId, Book book, string reason) =>
            AddBookNotification(borrowerId, book,
                $"An admin cancelled your request to borrow \"{book.Title}\". Reason: {reason}",
                NotificationType.LoanRequestAnswered);

        public void NotifyReviewRemovedByAdmin(ReviewItem review, string reason) =>
            _dbContext.NotificationItems.Add(new NotificationItem
            {
                UserId = review.UserId,
                Message = $"An admin removed your review of \"{review.Work.Title}\". Reason: {reason}",
                Type = NotificationType.ReviewRemovedByAdmin,
                BookId = review.BookId,
            });

        public void NotifyOwnerOfAdminRequestCancel(Book book, string borrowerId, string borrowerUserName, string reason) =>
            NotifyOwner(book, $"An admin cancelled {borrowerUserName}'s request to borrow your book \"{book.Title}\". Reason: {reason}",
                NotificationType.BookLoanChangedByAdmin, borrowerId);

        public void NotifyLoanDueDateChanged(string borrowerId, Book book, string? changedById, string changedBy, DateOnly dueDate) =>
            AddBookNotification(borrowerId, book,
                $"{changedBy} changed the due date of \"{book.Title}\". It's now due back on {dueDate:yyyy-MM-dd}.",
                NotificationType.LoanDueDateChanged, changedById);

        public void NotifyLoanDueSoon(string borrowerId, Book book, string ownerUserName, DateOnly dueDate) =>
            AddBookNotification(borrowerId, book,
                $"\"{book.Title}\" is due back to {ownerUserName} on {dueDate:yyyy-MM-dd}.",
                NotificationType.ReturnReminderDue, book.OwnerId);

        public void NotifyLoanOverdue(Book book, string? borrowerId, string borrower, DateOnly dueDate) =>
            NotifyOwner(book, $"\"{book.Title}\" was due back from {borrower} on {dueDate:yyyy-MM-dd}. You can change the due date or mark it returned in My books.",
                NotificationType.LoanOverdue, borrowerId);

        public void NotifyOwnerOfAdminDueDateChange(Book book, string? borrowerId, string borrower, DateOnly dueDate, string reason) =>
            NotifyOwner(book, $"An admin changed the due date of your book \"{book.Title}\", lent to {borrower}, to {dueDate:yyyy-MM-dd}. Reason: {reason}",
                NotificationType.BookLoanChangedByAdmin, borrowerId);

        public void NotifyExtensionRequested(Book book, string? borrowerId, string borrowerUserName, DateOnly dueDate) =>
            NotifyOwner(book, $"{borrowerUserName} requests an extension of \"{book.Title}\" until {dueDate:yyyy-MM-dd}.",
                NotificationType.LoanExtensionRequested, borrowerId);

        public void NotifyExtensionApproved(string borrowerId, Book book, string? answeredById, string answeredBy, DateOnly dueDate) =>
            AddBookNotification(borrowerId, book,
                $"{answeredBy} said yes: you can keep \"{book.Title}\" until {dueDate:yyyy-MM-dd}.",
                NotificationType.LoanExtensionAnswered, answeredById);

        public void NotifyExtensionDeclined(string borrowerId, Book book, string? answeredById, string answeredBy, DateOnly dueDate) =>
            AddBookNotification(borrowerId, book,
                $"{answeredBy} said no to more time with \"{book.Title}\". It's still due {dueDate:yyyy-MM-dd}.",
                NotificationType.LoanExtensionAnswered, answeredById);

        public void NotifyOwnerOfAdminExtensionDecline(Book book, string? borrowerId, string borrowerUserName, string reason) =>
            NotifyOwner(book, $"An admin declined {borrowerUserName}'s request to extend the loan of your book \"{book.Title}\". Reason: {reason}",
                NotificationType.BookLoanChangedByAdmin, borrowerId);

        // About several books, so it points at none
        public async Task NotifySharingEndedAsync(string friendId, string ownerId, string ownerUserName)
        {
            if (!await WantsAsync(friendId, NotificationType.SharingEnded))
                return;
            _dbContext.NotificationItems.Add(new NotificationItem
            {
                UserId = friendId,
                Message = $"{ownerUserName} no longer shares their physical library with you, so your requests for {ownerUserName}'s books were cancelled.",
                Type = NotificationType.SharingEnded,
                RelatedUserId = ownerId,
            });
        }

        public async Task NotifyFriendAddedBookAsync(int bookId)
        {
            var book = await _dbContext.Books
                .Where(b => b.BookId == bookId && b.OwnerId != null)
                .Select(b => new { b.BookId, b.Title, b.BookType, OwnerId = b.OwnerId!, OwnerUserName = b.Owner!.UserName })
                .FirstOrDefaultAsync();
            // Which sharing setting lets a friend see it, as in BookVisibility
            SharingSetting? setting = book?.BookType switch
            {
                BookTypeEnums.Paperback or BookTypeEnums.Hardcover => SharingSetting.PhysicalLibrary,
                BookTypeEnums.EBook => SharingSetting.Ebooks,
                _ => null,
            };
            if (book == null || setting == null)
                return;

            var ownerId = book.OwnerId;
            var turnedOnBy = Chose(NotificationType.FriendAddedBook, enabled: true);
            var friendIds = await _dbContext.Friendships
                .Where(FriendSharing.SharedBy(ownerId, setting.Value))
                .Select(f => f.RequesterId == ownerId ? f.AddresseeId : f.RequesterId)
                .Where(id => turnedOnBy.Contains(id))
                .ToListAsync();
            foreach (var friendId in friendIds)
            {
                _dbContext.NotificationItems.Add(new NotificationItem
                {
                    UserId = friendId,
                    Message = $"{book.OwnerUserName} added {book.Title}.",
                    Type = NotificationType.FriendAddedBook,
                    BookId = book.BookId,
                    RelatedUserId = ownerId,
                });
            }
        }

        public async Task NotifyFriendReviewedAsync(ReviewItem review, string reviewerUserName)
        {
            var reviewerId = review.UserId;
            var friendIds = _dbContext.Friendships
                .Where(f => f.Status == FriendshipStatus.Accepted && (f.RequesterId == reviewerId || f.AddresseeId == reviewerId))
                .Select(f => f.RequesterId == reviewerId ? f.AddresseeId : f.RequesterId);
            var turnedOffBy = Chose(NotificationType.FriendReviewed, enabled: false);

            // Lost and removed copies don't count, as in BookVisibility
            var copies = await _dbContext.Books
                .Where(b => b.WorkId == review.WorkId && b.OwnerId != null
                    && b.AdminStatus == null && b.BookStatus != BookStatusEnum.Lost
                    && friendIds.Contains(b.OwnerId) && !turnedOffBy.Contains(b.OwnerId))
                .Select(b => new { OwnerId = b.OwnerId!, b.BookId, b.Title })
                .ToListAsync();

            // One per owner, on their lowest copy
            foreach (var copy in copies.GroupBy(c => c.OwnerId).Select(g => g.MinBy(c => c.BookId)!))
            {
                _dbContext.NotificationItems.Add(new NotificationItem
                {
                    UserId = copy.OwnerId,
                    Message = $"{reviewerUserName} reviewed {copy.Title}.",
                    Type = NotificationType.FriendReviewed,
                    BookId = copy.BookId,
                    RelatedUserId = reviewerId,
                    ReviewId = review.Id,
                });
            }
        }

        public async Task<APIResponse<List<NotificationSettingDto>>> GetSettingsAsync(string userId)
        {
            var chosen = await _dbContext.NotificationPreferences
                .Where(p => p.UserId == userId)
                .ToDictionaryAsync(p => p.Type, p => p.Enabled);
            // No row is the type's default
            return Ok(NotificationSettings.CanBeTurnedOff
                .Select(type => new NotificationSettingDto
                {
                    Type = type,
                    Enabled = chosen.TryGetValue(type, out var enabled) ? enabled : NotificationSettings.IsOnByDefault(type),
                })
                .ToList());
        }

        public async Task<APIResponse<NotificationSettingDto>> SetSettingAsync(string userId, NotificationType type, bool enabled)
        {
            if (!NotificationSettings.CanBeTurnedOff.Contains(type))
            {
                return new APIResponse<NotificationSettingDto>
                {
                    IsSuccess = false,
                    StatusCode = HttpStatusCode.BadRequest,
                    ErrorMessages = { "This notification can't be turned off." },
                };
            }

            var preference = await _dbContext.NotificationPreferences
                .FirstOrDefaultAsync(p => p.UserId == userId && p.Type == type);
            if (preference == null)
                _dbContext.NotificationPreferences.Add(new NotificationPreference { UserId = userId, Type = type, Enabled = enabled });
            else
                preference.Enabled = enabled;
            await _dbContext.SaveChangesAsync();

            return Ok(new NotificationSettingDto { Type = type, Enabled = enabled });
        }

        // #189: the users who turned this type on (enabled) or off in Settings. A subquery, so the
        // check runs in the same SQL statement. Users without a row get the type's default.
        private IQueryable<string> Chose(NotificationType type, bool enabled) =>
            _dbContext.NotificationPreferences
                .Where(p => p.Type == type && p.Enabled == enabled)
                .Select(p => p.UserId);

        // #189: whether this user gets this type: their choice, or the type's default
        private async Task<bool> WantsAsync(string userId, NotificationType type) =>
            await _dbContext.NotificationPreferences
                .Where(p => p.UserId == userId && p.Type == type)
                .Select(p => (bool?)p.Enabled)
                .FirstOrDefaultAsync() ?? NotificationSettings.IsOnByDefault(type);

        // relatedUserId: the person named in the message, for a link to their page (#144)
        private void AddBookNotification(string userId, Book book, string message, NotificationType type, string? relatedUserId = null) =>
            _dbContext.NotificationItems.Add(new NotificationItem
            {
                UserId = userId,
                Message = message,
                Type = type,
                BookId = book.BookId,
                RelatedUserId = relatedUserId,
            });

        // The book still exists here, so the notification points at it
        private void NotifyOwner(Book book, string message, NotificationType type, string? relatedUserId = null)
        {
            if (book.OwnerId is null)
                return;
            _dbContext.NotificationItems.Add(new NotificationItem
            {
                UserId = book.OwnerId,
                Message = message,
                Type = type,
                BookId = book.BookId,
                RelatedUserId = relatedUserId,
            });
        }

        public async Task<APIResponse<PagedResult<NotificationItemDto>>> GetMyNotificationsAsync(
            string userId, bool unreadOnly, int page, int pageSize)
        {
            pageSize = Math.Clamp(pageSize, 1, MaxPageSize);
            page = Math.Max(1, page);

            var mine = Mine(userId);
            if (unreadOnly)
                mine = mine.Where(n => !n.IsRead);

            var total = await mine.CountAsync();
            var items = await mine
                .OrderByDescending(n => n.CreatedAt)
                .ThenByDescending(n => n.Id)
                .Skip((page - 1) * pageSize)
                .Take(pageSize)
                .Select(ToDtoExpression)
                .ToListAsync();

            return Ok(new PagedResult<NotificationItemDto>
            {
                Items = items,
                TotalCount = total,
                Page = page,
                PageSize = pageSize,
            });
        }

        public async Task<APIResponse<int>> GetUnreadCountAsync(string userId) =>
            Ok(await Mine(userId).CountAsync(n => !n.IsRead));

        public async Task<APIResponse<NotificationItemDto>> MarkAsReadAsync(string userId, int notificationId)
        {
            // Filtered on the user too, so another user's id looks exactly like a missing one
            var notification = await _dbContext.NotificationItems
                .FirstOrDefaultAsync(n => n.Id == notificationId && n.UserId == userId);
            if (notification == null)
            {
                return new APIResponse<NotificationItemDto>
                {
                    IsSuccess = false,
                    StatusCode = HttpStatusCode.NotFound,
                    ErrorMessages = { "Notification not found." },
                };
            }

            if (!notification.IsRead)
            {
                notification.IsRead = true;
                await _dbContext.SaveChangesAsync();
            }

            return Ok(ToDto(notification));
        }

        public async Task<APIResponse<int>> MarkAllAsReadAsync(string userId)
        {
            // One UPDATE in the database instead of loading every notification first
            var changed = await Mine(userId)
                .Where(n => !n.IsRead)
                .ExecuteUpdateAsync(s => s.SetProperty(n => n.IsRead, true));

            return Ok(changed);
        }

        // Every read and change starts here, so nothing can reach another user's notifications
        private IQueryable<NotificationItem> Mine(string userId) =>
            _dbContext.NotificationItems.Where(n => n.UserId == userId);

        private static APIResponse<T> Ok<T>(T result) => new()
        {
            IsSuccess = true,
            StatusCode = HttpStatusCode.OK,
            Result = result,
        };

        // What the others are told happened. The admin's reason is only for the owner.
        private static string WhatHappenedTo(string title, BookRemovedReason reason) => reason switch
        {
            BookRemovedReason.RemovedFromSharedLibrary => $"\"{title}\" was removed from the shared library",
            BookRemovedReason.DeletedByOwner => $"\"{title}\" was removed by its owner",
            BookRemovedReason.DeletedByAdminFromOwner => $"\"{title}\" was removed",
            BookRemovedReason.AccountDeleted => $"\"{title}\" was removed because its owner deleted their account",
            _ => throw new ArgumentOutOfRangeException(nameof(reason), reason, null),
        };
    }
}
