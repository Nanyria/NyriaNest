using NyriaNest.Application.Common;
using NyriaNest.Application.Interfaces;
using NyriaNest.Domain.Entities;
using NyriaNest.Domain.Enums;
using System.Net;

namespace NyriaNest.Application.Loans
{
    public interface IAvailabilityService
    {
        Task<APIResponse<Book>> UpdateBookStatusAsync(Book book, string? userId, BookStatusEnum bookStatus, string? notes);
        void RecalculateAvailabilityDates(Book book);
        void AddStatusHistoryItem(User user, Book book, BookStatusEnum bookStatus, string? notes);
        Book GetBookStatus(Book book, BookStatusEnum bookStatus);
        void RecalculateBookStatus(Book book);
    }

    /// <summary>
    /// A book's status, the reservation queue's expected dates, and the status history,
    /// shared by loans, reservations, the admin status and user deletion.
    /// Moved out of BookService unchanged (#116).
    /// </summary>
    public class AvailabilityService : IAvailabilityService
    {
        // How long a loan lasts. Used for the due date and for spacing out the
        // reservation queue, so the two can't drift apart.
        public const int LoanPeriodMonths = 1;

        private readonly IUserRepo _userRepo;
        private readonly IBookRepo _bookRepo;
        private readonly IAppDbContext _dbContext;

        public AvailabilityService(IUserRepo userRepo, IBookRepo bookRepo, IAppDbContext dbContext)
        {
            _userRepo = userRepo;
            _bookRepo = bookRepo;
            _dbContext = dbContext;
        }

        public async Task<APIResponse<Book>> UpdateBookStatusAsync(Book book, string? userId, BookStatusEnum bookStatus, string? notes)
        {
            var response = new APIResponse<Book>
            {
                IsSuccess = false,
                StatusCode = HttpStatusCode.BadRequest
            };

            User? user = null;
            if (!string.IsNullOrEmpty(userId))
                user = await _userRepo.GetByIdAsync<User>(userId);

            if (book == null)
            {
                response.ErrorMessages.Add("Book not found.");
                response.StatusCode = HttpStatusCode.NotFound;
                return response;
            }

            var newBookStatus = GetBookStatus(book, bookStatus);

            // Only add status history if user is present
            if (user != null)
                AddStatusHistoryItem(user, book, bookStatus, notes);

            if (user != null)
                await _userRepo.UpdateAsync(user);

            await _bookRepo.UpdateAsync(book);
            await _bookRepo.SaveAsync();

            response.Result = newBookStatus;
            response.IsSuccess = true;
            response.StatusCode = HttpStatusCode.OK;
            return response;
        }
        /// <summary>
        /// Recalculates when the book is expected to be available for each person in
        /// the reservation queue. Call it whenever the loan or the queue changes.
        /// A reservation's AvailabilityDate is an estimate, not a hold expiry.
        /// </summary>
        // Plain (not async) on purpose: it only updates tracked entities in memory,
        // and callers used to block on it with .Wait(), which can deadlock.
        public void RecalculateAvailabilityDates(Book book)
        {
            // The queue starts when the current loan is due, or today if nobody has the book
            var baseDate = book.CheckedOutBy?.ReturnDate ?? DateTime.UtcNow;

            // First come, first served
            var queue = book.Reservations
                .OrderBy(r => r.ReservationDate)
                .ToList();

            // Each person after the first waits one more loan period
            for (int i = 0; i < queue.Count; i++)
            {
                queue[i].AvailabilityDate = baseDate.AddMonths(i * LoanPeriodMonths);
            }

            // The book's own date is when the last person in the queue gets it
            // (or when it's free, if there's no queue)
            book.AvailabilityDate = queue.Count > 0
                ? queue[^1].AvailabilityDate ?? baseDate
                : baseDate;
        }
        public void AddStatusHistoryItem(User user, Book book, BookStatusEnum bookStatus, string? notes)
        {
            var statusHistoryItem = new StatusHistoryItem
            {
                UserId = user.Id,
                BookId = book.BookId,
                BookStatus = bookStatus,
                Timestamp = DateTime.UtcNow,
                Notes = notes
            };

            _dbContext.StatusHistoryItems.Add(statusHistoryItem);
            user.UserHistory.Add(statusHistoryItem);
            book.StatusHistory.Add(statusHistoryItem);

        }
        public Book GetBookStatus(Book book, BookStatusEnum bookStatus)
        {
            if (KeepsLostOrRemoved(book))
                return book;
            // No loan any more: Reserved if anyone is queued, else Available
            if (book.CheckedOutBy == null && bookStatus == BookStatusEnum.CheckedOut)
                book.BookStatus = StatusFromLoanAndQueue(book);
            else if (book.BookStatus != bookStatus)
                book.BookStatus = StatusFromLoanAndQueue(book);

            return book;
        }

        /// <summary>
        /// Works the book's status out from where it stands: CheckedOut while someone has it
        /// (a cancelled reservation doesn't end the loan, #39), else Reserved if anyone is
        /// queued, else Available. Lost and an admin's Removed stay.
        /// </summary>
        public void RecalculateBookStatus(Book book)
        {
            if (KeepsLostOrRemoved(book))
                return;
            book.BookStatus = StatusFromLoanAndQueue(book);
        }

        private static bool KeepsLostOrRemoved(Book book)
        {
            // Lost stays Lost until it's found again (#134), and it's checked before Removed so a
            // book that is both stays Lost once an admin restores it
            if (book.BookStatus == BookStatusEnum.Lost)
                return true;
            // An admin's Removed always wins
            if (book.AdminStatus == BookStatusEnum.Removed)
            {
                book.BookStatus = BookStatusEnum.Removed;
                return true;
            }
            return false;
        }

        private static BookStatusEnum StatusFromLoanAndQueue(Book book) =>
            book.CheckedOutBy != null
                ? BookStatusEnum.CheckedOut
                : (book.Reservations != null && book.Reservations.Any())
                    ? BookStatusEnum.Reserved
                    : BookStatusEnum.Available;
    }
}
