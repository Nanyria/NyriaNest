using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using NyriaNest.Application.Common;
using NyriaNest.Application.DTOs.Loans;
using NyriaNest.Application.Interfaces;
using NyriaNest.Application.Notifications;
using NyriaNest.Domain.Entities;
using NyriaNest.Domain.Enums;
using NyriaNest.Domain.Rules;
using System.Linq.Expressions;
using System.Net;

namespace NyriaNest.Application.Loans
{
    /// <summary>
    /// A friend asks to borrow a physical book, and the owner chooses (#85). Who may ask is the
    /// Library's rule (BookVisibility): a book you can't see looks missing. Several friends may ask
    /// while the book is free, one open request each; once it's lent, they reserve instead.
    /// Accepting one lends the book as a normal loan; the other open requests join the queue, and
    /// when the book comes back the queue opens again as requests (OpenQueueAsync). Both ways keep
    /// the date each friend started waiting.
    /// A request that isn't yours to answer or withdraw looks missing (404).
    /// </summary>
    public interface IBorrowRequestService
    {
        Task<APIResponse<BorrowRequestDto>> RequestAsync(string borrowerId, int bookId);
        /// <summary>The owner lends the book to this friend, due on dueDate (today or later; a month from now when left out, #133).</summary>
        Task<APIResponse<BorrowRequestDto>> AcceptAsync(string ownerId, int requestId, DateOnly? dueDate = null);
        Task<APIResponse<BorrowRequestDto>> DeclineAsync(string ownerId, int requestId);
        Task<APIResponse<BorrowRequestDto>> CancelAsync(string borrowerId, int requestId);

        /// <summary>
        /// A friend's book came back: if it's free, each reservation becomes an open request (waiting
        /// since the reservation, available from now) and the owner chooses. Tells each friend, and
        /// the owner once. Sets the book's status and date. Needs the book's loan, reservations and
        /// owner loaded. Doesn't save: the caller saves it together with the return.
        /// </summary>
        Task OpenQueueAsync(Book book);

        /// <summary>
        /// Support (#50): an admin cancels an open request, with a reason. Recorded in the book's
        /// history (the admin and the reason), and the friend and the owner are both told why.
        /// </summary>
        Task<APIResponse<BorrowRequestDto>> AdminCancelAsync(string adminId, int requestId, string? reason);

        /// <summary>Support (#50): every request for a book, finished ones too, newest first (admins only).</summary>
        Task<APIResponse<List<BorrowRequestDto>>> GetBookRequestsAsync(int bookId);

        /// <summary>The open requests for the owner's books, to accept or decline, longest waiting first (#85).</summary>
        Task<APIResponse<List<BorrowRequestDto>>> GetIncomingAsync(string ownerId);

        /// <summary>
        /// The friend's own open requests, waiting for an answer, longest waiting first (#85). With
        /// <paramref name="includeAnswered"/> (10f, the Requests page's History) the finished ones follow,
        /// the newest answer first; Queued isn't an answer (the request the queue opens carries on from it).
        /// </summary>
        Task<APIResponse<List<BorrowRequestDto>>> GetMineAsync(string borrowerId, bool includeAnswered = false);
    }

    public class BorrowRequestService : IBorrowRequestService
    {
        private const string AlreadyAnswered = "This request has already been answered.";

        private readonly IAppDbContext _db;
        private readonly IUserRepo _userRepo;
        private readonly INotificationService _notifications;
        private readonly IAvailabilityService _availability;
        private readonly TimeProvider _clock;
        private readonly ILogger<BorrowRequestService> _logger;

        public BorrowRequestService(IAppDbContext db, IUserRepo userRepo, INotificationService notifications,
            IAvailabilityService availability, TimeProvider clock, ILogger<BorrowRequestService> logger)
        {
            _db = db;
            _userRepo = userRepo;
            _notifications = notifications;
            _availability = availability;
            _clock = clock;
            _logger = logger;
        }

        private DateTime Now => _clock.GetUtcNow().UtcDateTime;

        public async Task<APIResponse<BorrowRequestDto>> RequestAsync(string borrowerId, int bookId)
        {
            // The Library's rule: a friend who isn't shared with, a stranger or a taken-down book all look missing
            var book = await _db.Books
                .Where(BookVisibility.VisibleTo(borrowerId, _db.Friendships))
                .Include(b => b.CheckedOutBy)
                .Include(b => b.Owner)
                .FirstOrDefaultAsync(b => b.BookId == bookId);
            if (book == null)
                return Failure(HttpStatusCode.NotFound, $"Book {bookId} was not found.");
            if (book.OwnerId == null)
                return Failure(HttpStatusCode.BadRequest, "Books in the shared library are read, not borrowed.");
            if (book.OwnerId == borrowerId)
                return Failure(HttpStatusCode.BadRequest, "This is your own book.");
            if (!Lending.IsLendable(book.BookType))
                return Failure(HttpStatusCode.BadRequest, Lending.NotLendableMessage);
            if (book.CheckedOutBy != null)
                return Failure(HttpStatusCode.Conflict, "This book is lent out right now. You can reserve it instead.");
            // A free book can always be asked for: the owner sees everyone's "waiting since" and chooses
            if (await _db.BorrowRequests.AnyAsync(r =>
                    r.BookId == bookId && r.BorrowerId == borrowerId && r.Status == BorrowRequestStatus.Requested))
                return Failure(HttpStatusCode.Conflict, "You've already asked to borrow this book.");

            var borrowerName = await UserNameOfAsync(borrowerId);
            var now = Now;
            var request = new BorrowRequest
            {
                BookId = book.BookId,
                BorrowerId = borrowerId,
                Status = BorrowRequestStatus.Requested,
                RequestedAt = now,
                AvailableAt = now, // the book is free, so it's available from the moment they ask
            };
            _db.BorrowRequests.Add(request);
            _notifications.NotifyBorrowRequested(book, borrowerId, borrowerName);

            // The unique index (one open request per friend and book) catches a double click
            var saved = await SaveAsync(book.BookId, "asked for", "You've already asked to borrow this book.");
            return saved ?? Ok(ToDto(request, book, borrowerName));
        }

        public async Task<APIResponse<BorrowRequestDto>> AcceptAsync(string ownerId, int requestId, DateOnly? dueDate = null)
        {
            var request = await OwnersRequestAsync(ownerId, requestId);
            if (request == null)
                return NotFound(requestId);
            if (request.Status != BorrowRequestStatus.Requested)
                return Failure(HttpStatusCode.Conflict, AlreadyAnswered);

            var book = request.Book;
            if (book.AdminStatus != null || book.BookStatus == BookStatusEnum.Lost)
                return Failure(HttpStatusCode.Conflict, "This book isn't available.");
            if (book.CheckedOutBy != null)
                return Failure(HttpStatusCode.Conflict, "This book is already lent out. Mark it returned first.");

            var now = Now;
            // #133: lent today, so due today at the earliest; a chosen day counts from midnight UTC
            if (dueDate < DateOnly.FromDateTime(now))
                return Failure(HttpStatusCode.BadRequest, "The due date can't be before today.");
            var ownerName = book.Owner?.UserName ?? "";
            var borrowerName = DeletedUsers.NameOf(request.Borrower);

            // A normal loan, as the rest of the loan system knows it
            var loan = new CheckedOutItem
            {
                BookId = book.BookId,
                UserId = request.BorrowerId,
                CheckOutDate = now,
                ReturnDate = dueDate is { } chosen
                    ? chosen.ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc)
                    : now.AddMonths(AvailabilityService.LoanPeriodMonths),
            };
            _db.CheckOutItems.Add(loan);
            book.CheckedOutBy = loan;
            book.BookStatus = BookStatusEnum.CheckedOut;
            request.Status = BorrowRequestStatus.Lent;
            request.AnsweredAt = now;

            // A reservation of the borrower's own is used up by the loan
            var ownReservation = book.Reservations.FirstOrDefault(r => r.UserId == request.BorrowerId);
            if (ownReservation != null)
            {
                book.Reservations.Remove(ownReservation);
                _db.ReservationItems.Remove(ownReservation);
            }

            // The owner chose: everyone else who asked joins the queue, keeping the time they asked
            var others = await _db.BorrowRequests
                .Where(r => r.BookId == book.BookId && r.Status == BorrowRequestStatus.Requested && r.Id != request.Id)
                .OrderBy(r => r.RequestedAt)
                .ToListAsync();
            foreach (var other in others)
            {
                other.Status = BorrowRequestStatus.Queued;
                other.AnsweredAt = now;
                if (book.Reservations.All(r => r.UserId != other.BorrowerId))
                {
                    var reservation = new ReservationItem
                    {
                        BookId = book.BookId,
                        UserId = other.BorrowerId,
                        ReservationDate = other.RequestedAt,
                    };
                    book.Reservations.Add(reservation);
                    _db.ReservationItems.Add(reservation);
                }
                _notifications.NotifyBorrowRequestQueued(other.BorrowerId, book, ownerName);
            }

            // The queue waits for this loan's due date; the book's date is when the last in line gets it
            _availability.RecalculateAvailabilityDates(book);

            _db.StatusHistoryItems.Add(new StatusHistoryItem
            {
                BookId = book.BookId,
                UserId = ownerId,
                BookStatus = BookStatusEnum.CheckedOut,
                Timestamp = now,
                Notes = $"Lent to {borrowerName}",
            });
            _notifications.NotifyBorrowRequestAccepted(request.BorrowerId, book, ownerName, loan.ReturnDate);

            // CheckOutItems.BookId is unique: lending it twice at the same moment fails here, not with a 500
            var saved = await SaveAsync(book.BookId, "lent", "Someone just lent this book. Please refresh.");
            return saved ?? Ok(ToDto(request, book, borrowerName));
        }

        public async Task<APIResponse<BorrowRequestDto>> DeclineAsync(string ownerId, int requestId)
        {
            var request = await OwnersRequestAsync(ownerId, requestId);
            if (request == null)
                return NotFound(requestId);
            if (request.Status != BorrowRequestStatus.Requested)
                return Failure(HttpStatusCode.Conflict, AlreadyAnswered);

            request.Status = BorrowRequestStatus.Declined;
            request.AnsweredAt = Now;
            _notifications.NotifyBorrowRequestDeclined(request.BorrowerId, request.Book, request.Book.Owner?.UserName ?? "");

            var saved = await SaveAsync(request.BookId, "declined", AlreadyAnswered);
            return saved ?? Ok(ToDto(request, request.Book, DeletedUsers.NameOf(request.Borrower)));
        }

        public async Task<APIResponse<BorrowRequestDto>> CancelAsync(string borrowerId, int requestId)
        {
            var request = await Requests().FirstOrDefaultAsync(r => r.Id == requestId && r.BorrowerId == borrowerId);
            if (request == null)
                return NotFound(requestId);
            if (request.Status != BorrowRequestStatus.Requested)
                return Failure(HttpStatusCode.Conflict, AlreadyAnswered);

            // The owner isn't told: nothing for them to do, and the request just leaves their list.
            // Withdrawn, not Cancelled (10f): the friend's history tells the two apart.
            request.Status = BorrowRequestStatus.Withdrawn;
            request.AnsweredAt = Now;

            var saved = await SaveAsync(request.BookId, "withdrawn", AlreadyAnswered);
            return saved ?? Ok(ToDto(request, request.Book, DeletedUsers.NameOf(request.Borrower)));
        }

        public async Task<APIResponse<BorrowRequestDto>> AdminCancelAsync(string adminId, int requestId, string? reason)
        {
            // Support always says why: both the friend and the owner are told
            var why = reason?.Trim();
            if (string.IsNullOrEmpty(why))
                return Failure(HttpStatusCode.BadRequest, "Give a reason: the friend and the owner are told why.");

            var request = await Requests().FirstOrDefaultAsync(r => r.Id == requestId);
            if (request == null)
                return NotFound(requestId);
            if (request.Status != BorrowRequestStatus.Requested)
                return Failure(HttpStatusCode.Conflict, AlreadyAnswered);

            var now = Now;
            var book = request.Book;
            var borrowerName = DeletedUsers.NameOf(request.Borrower);
            request.Status = BorrowRequestStatus.Cancelled;
            request.AnsweredAt = now;

            // Recorded where the admin's other actions on a book are; the book's status doesn't change
            _db.StatusHistoryItems.Add(new StatusHistoryItem
            {
                BookId = book.BookId,
                UserId = adminId,
                BookStatus = book.BookStatus,
                Timestamp = now,
                Notes = $"Request from {borrowerName} cancelled by an admin: {why}",
            });
            _notifications.NotifyRequestCancelledByAdmin(request.BorrowerId, book, why);
            _notifications.NotifyOwnerOfAdminRequestCancel(book, request.BorrowerId, borrowerName, why);

            var saved = await SaveAsync(book.BookId, "cancelled by an admin", AlreadyAnswered);
            return saved ?? Ok(ToDto(request, book, borrowerName));
        }

        public async Task<APIResponse<List<BorrowRequestDto>>> GetBookRequestsAsync(int bookId)
        {
            if (!await _db.Books.AnyAsync(b => b.BookId == bookId))
                return new APIResponse<List<BorrowRequestDto>>
                {
                    IsSuccess = false,
                    StatusCode = HttpStatusCode.NotFound,
                    ErrorMessages = { $"Book {bookId} was not found." },
                };

            var requests = await _db.BorrowRequests
                .AsNoTracking()
                .Include(r => r.Borrower)
                .Include(r => r.Book).ThenInclude(b => b.Owner)
                .Where(r => r.BookId == bookId)
                .OrderByDescending(r => r.RequestedAt)
                .ToListAsync();

            return new APIResponse<List<BorrowRequestDto>>
            {
                IsSuccess = true,
                StatusCode = HttpStatusCode.OK,
                Result = requests.Select(r => ToDto(r, r.Book, DeletedUsers.NameOf(r.Borrower))).ToList(),
            };
        }

        public Task<APIResponse<List<BorrowRequestDto>>> GetIncomingAsync(string ownerId) =>
            OpenRequestsAsync(r => r.Book.OwnerId == ownerId);

        public async Task<APIResponse<List<BorrowRequestDto>>> GetMineAsync(string borrowerId, bool includeAnswered = false)
        {
            var open = await OpenRequestsAsync(r => r.BorrowerId == borrowerId);
            if (!includeAnswered)
                return open;

            var answered = await _db.BorrowRequests
                .AsNoTracking()
                .Include(r => r.Borrower)
                .Include(r => r.Book).ThenInclude(b => b.Owner)
                .Where(r => r.BorrowerId == borrowerId
                    && r.Status != BorrowRequestStatus.Requested
                    && r.Status != BorrowRequestStatus.Queued)
                .OrderByDescending(r => r.AnsweredAt)
                .ThenByDescending(r => r.Id)
                .ToListAsync();

            open.Result!.AddRange(answered.Select(r => ToDto(r, r.Book, DeletedUsers.NameOf(r.Borrower))));
            return open;
        }

        private async Task<APIResponse<List<BorrowRequestDto>>> OpenRequestsAsync(Expression<Func<BorrowRequest, bool>> whose)
        {
            var requests = await _db.BorrowRequests
                .AsNoTracking()
                .Include(r => r.Borrower)
                .Include(r => r.Book).ThenInclude(b => b.Owner)
                .Where(r => r.Status == BorrowRequestStatus.Requested)
                .Where(whose)
                .OrderBy(r => r.RequestedAt) // "waiting since"
                .ToListAsync();

            return new APIResponse<List<BorrowRequestDto>>
            {
                IsSuccess = true,
                StatusCode = HttpStatusCode.OK,
                Result = requests.Select(r => ToDto(r, r.Book, DeletedUsers.NameOf(r.Borrower))).ToList(),
            };
        }

        // Was QueueHandOver until #85 step 5c: the other half of AcceptAsync's "join the queue"
        public async Task OpenQueueAsync(Book book)
        {
            // Only friends' books have a queue to open, and only when nobody has them
            if (book.OwnerId == null || book.AdminStatus != null || book.BookStatus == BookStatusEnum.Lost
                || book.CheckedOutBy != null)
                return;

            var now = Now;
            var queue = book.Reservations.OrderBy(r => r.ReservationDate).ToList();
            var waitingIds = queue.Select(r => r.UserId).ToList();
            var names = await _userRepo.FindByCondition<User>(u => waitingIds.Contains(u.Id))
                .ToDictionaryAsync(u => u.Id, u => u.UserName ?? "");
            var ownerName = book.Owner?.UserName ?? "";

            var asked = new List<string>();
            foreach (var reservation in queue)
            {
                book.Reservations.Remove(reservation);
                _db.ReservationItems.Remove(reservation);

                // Reserving is refused while you have an open request, but never ask twice
                var alreadyAsked = await _db.BorrowRequests.AnyAsync(r =>
                    r.BookId == book.BookId && r.BorrowerId == reservation.UserId && r.Status == BorrowRequestStatus.Requested);
                if (alreadyAsked)
                    continue;

                _db.BorrowRequests.Add(new BorrowRequest
                {
                    BookId = book.BookId,
                    BorrowerId = reservation.UserId,
                    Status = BorrowRequestStatus.Requested,
                    RequestedAt = reservation.ReservationDate, // waiting since they reserved
                    AvailableAt = now,                         // the reminder and expiry count from here
                });
                _notifications.NotifyQueueTurn(reservation.UserId, book, ownerName);
                asked.Add(names.GetValueOrDefault(reservation.UserId, ""));
            }

            // One message to the owner, naming everyone waiting, in the order they started
            if (asked.Count > 0)
                _notifications.NotifyQueueOpened(book, asked);

            // Free, with no queue left: available from now
            book.BookStatus = BookStatusEnum.Available;
            _availability.RecalculateAvailabilityDates(book);
        }

        // ---- Helpers ----

        private IQueryable<BorrowRequest> Requests() => _db.BorrowRequests
            .Include(r => r.Borrower)
            .Include(r => r.Book).ThenInclude(b => b.Owner)
            .Include(r => r.Book).ThenInclude(b => b.CheckedOutBy)
            .Include(r => r.Book).ThenInclude(b => b.Reservations);

        // Filtered on the owner too, so someone else's request looks exactly like a missing one
        private Task<BorrowRequest?> OwnersRequestAsync(string ownerId, int requestId) =>
            Requests().FirstOrDefaultAsync(r => r.Id == requestId && r.Book.OwnerId == ownerId);

        private async Task<string> UserNameOfAsync(string userId) =>
            await _userRepo.FindByCondition<User>(u => u.Id == userId).Select(u => u.UserName).FirstOrDefaultAsync() ?? "";

        /// <summary>Saves; null when it worked, otherwise the response to give. A unique index clash is a 409.</summary>
        private async Task<APIResponse<BorrowRequestDto>?> SaveAsync(int bookId, string action, string conflictMessage)
        {
            try
            {
                await _db.SaveChangesAsync();
                return null;
            }
            catch (DbUpdateException ex)
            {
                _logger.LogWarning(ex, "Could not save book {BookId} as {Action}.", bookId, action);
                return Failure(HttpStatusCode.Conflict, conflictMessage);
            }
        }

        private static BorrowRequestDto ToDto(BorrowRequest r, Book book, string borrowerName) => new()
        {
            Id = r.Id,
            BookId = book.BookId,
            BookTitle = book.Title,
            BookAuthor = book.Author,
            CoverImagePath = book.CoverImagePath,
            OwnerUserName = book.Owner?.UserName ?? "",
            BorrowerId = r.BorrowerId,
            BorrowerUserName = borrowerName,
            Status = r.Status,
            RequestedAt = r.RequestedAt,
            AvailableAt = r.AvailableAt,
            AnsweredAt = r.AnsweredAt,
        };

        private static APIResponse<BorrowRequestDto> Ok(BorrowRequestDto dto) => new()
        {
            IsSuccess = true,
            StatusCode = HttpStatusCode.OK,
            Result = dto,
        };

        private static APIResponse<BorrowRequestDto> NotFound(int requestId) =>
            Failure(HttpStatusCode.NotFound, $"Borrow request {requestId} was not found.");

        private static APIResponse<BorrowRequestDto> Failure(HttpStatusCode status, string message) => new()
        {
            IsSuccess = false,
            StatusCode = status,
            ErrorMessages = { message },
        };
    }
}
