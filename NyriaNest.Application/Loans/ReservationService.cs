using AutoMapper;
using Microsoft.EntityFrameworkCore;
using NyriaNest.Application.Books;
using NyriaNest.Application.Common;
using NyriaNest.Application.DTOs.History;
using NyriaNest.Application.DTOs.Users;
using NyriaNest.Application.Interfaces;
using NyriaNest.Domain.Entities;
using NyriaNest.Domain.Enums;
using NyriaNest.Domain.Rules;
using System.Net;

namespace NyriaNest.Application.Loans
{
    public interface IReservationService
    {
        Task<APIResponse<List<ReservationItemDto>>> GetReservedBooksAsync(string userId);
        Task<APIResponse<UserDto>> ReserveBookAsync(string userId, int bookId);
        Task<APIResponse<UserDto>> CancelReservationAsync(string userId, int bookId);
        Task<APIResponse<List<BookReservationDto>>> GetBookReservationsAsync(int bookId);
    }

    /// <summary>
    /// The reservation queue: the user's reservations (list, reserve, cancel) and a book's whole
    /// queue for admins (#116). Since #85 the queue is for friends' physical books that are lent
    /// out; a free book is asked for (BorrowRequestService), and when it comes back the queue
    /// opens as requests. The shared library's e-books are read, not reserved.
    /// </summary>
    public class ReservationService : IReservationService
    {
        private readonly IUserRepo _userRepo;
        private readonly IBookRepo _bookRepo;
        private readonly IBookService _bookService;
        private readonly IAvailabilityService _availability;
        private readonly IAppDbContext _dbContext;
        private readonly IMapper _mapper;

        public ReservationService(IUserRepo userRepo, IBookRepo bookRepo, IBookService bookService,
            IAvailabilityService availability, IAppDbContext dbContext, IMapper mapper)
        {
            _userRepo = userRepo;
            _bookRepo = bookRepo;
            _bookService = bookService;
            _availability = availability;
            _dbContext = dbContext;
            _mapper = mapper;
        }

        public async Task<APIResponse<List<ReservationItemDto>>> GetReservedBooksAsync(string userId)
        {
            var response = new APIResponse<List<ReservationItemDto>>
            {
                IsSuccess = false,
                StatusCode = HttpStatusCode.BadRequest
            };

            // Check if user exists
            var user = await _userRepo.GetByIdAsync<User>(userId);
            if (user == null)
            {
                response.ErrorMessages.Add("User not found.");
                response.StatusCode = HttpStatusCode.NotFound;
                return response;
            }

            // Query ReservationItems directly and include the Book
            var reservations = await _dbContext.ReservationItems
                .Where(r => r.UserId == userId)
                .Include(r => r.Book).ThenInclude(b => b.Owner)
                .Include(r => r.Book).ThenInclude(b => b.Reservations)
                .Include(r => r.Book).ThenInclude(b => b.CheckedOutBy)
                .OrderByDescending(r => r.ReservationDate)
                .ToListAsync();

            // Map to DTOs
            var reservationDtos = _mapper.Map<List<ReservationItemDto>>(reservations);

            // The queue is oldest reservation first: my place is the number made before mine, plus one
            foreach (var (reservation, dto) in reservations.Zip(reservationDtos))
                dto.QueuePosition = reservation.Book.Reservations.Count(r => r.ReservationDate < reservation.ReservationDate) + 1;

            response.IsSuccess = true;
            response.StatusCode = HttpStatusCode.OK;
            response.Result = reservationDtos;
            return response;
        }
        public async Task<APIResponse<UserDto>> ReserveBookAsync(string userId, int bookId)
        {
            var response = new APIResponse<UserDto>
            {
                IsSuccess = false,
                StatusCode = HttpStatusCode.BadRequest
            };

            var user = await _userRepo.GetByIdAsync<User>(userId);
            var book = await _bookRepo.GetByIdAsync(bookId);

            if (user == null || book == null)
            {
                response.ErrorMessages.Add("User or Book not found.");
                response.StatusCode = HttpStatusCode.NotFound;
                return response;
            }

            // #85: the queue is for friends' physical books. The shared library holds e-books
            // (ADR 0004), which are read without a loan, so there's nothing to wait for.
            if (book.OwnerId == null)
                return Refused(HttpStatusCode.BadRequest, "Books in the shared library are read, not reserved.");

            // A friend's book has its own rules; null means they all pass
            if (await FriendsBookRefusalAsync(book, userId) is { } refusal)
                return refusal;

            if (user != null && book != null)
            {
                if (user.ReservedBooks.Any(r => r.BookId == book.BookId))
                {
                    response.ErrorMessages.Add("Book already reserved by user.");
                    response.StatusCode = HttpStatusCode.Conflict;
                    return response;
                }
                else if (user.CheckedOutBooks.Any(b => b.BookId == book.BookId))
                {
                    response.ErrorMessages.Add("Book already checked out by user.");
                    response.StatusCode = HttpStatusCode.Conflict;
                    return response;
                }
                ;

                AddReservation(user, book);

                await _availability.UpdateBookStatusAsync(book, user.Id, BookStatusEnum.Reserved, $"Book reserved by {user.UserName}"); // Update the book status to Reserved

                await _dbContext.SaveChangesAsync();

                response.IsSuccess = true;
                response.StatusCode = HttpStatusCode.OK;
                response.Result = _mapper.Map<UserDto>(user);
            }
            else
            {
                response.ErrorMessages.Add("User or Book not found.");
                response.StatusCode = HttpStatusCode.NotFound;
            }

            return response;
        }
        /// <summary>
        /// #85: who may queue for a friend's book. A book you can't see (not shared with you, or taken
        /// down) looks missing, as in the Library. The queue is for a book someone has; a free book is
        /// asked for instead (when it comes back, the queue's reservations become requests).
        /// </summary>
        private async Task<APIResponse<UserDto>?> FriendsBookRefusalAsync(Book book, string userId)
        {
            var visible = await _dbContext.Books
                .Where(BookVisibility.VisibleTo(userId, _dbContext.Friendships))
                .AnyAsync(b => b.BookId == book.BookId);
            if (!visible)
                return Refused(HttpStatusCode.NotFound, $"Book {book.BookId} was not found.");
            if (book.OwnerId == userId)
                return Refused(HttpStatusCode.BadRequest, "This is your own book.");
            if (book.CheckedOutBy == null)
                return Refused(HttpStatusCode.Conflict, "This book is free right now. You can ask to borrow it instead.");

            // Asking and reserving are one place in line, not two
            var asked = await _dbContext.BorrowRequests.AnyAsync(r =>
                r.BookId == book.BookId && r.BorrowerId == userId && r.Status == BorrowRequestStatus.Requested);
            if (asked)
                return Refused(HttpStatusCode.Conflict, "You've already asked to borrow this book.");
            return null;
        }

        private static APIResponse<UserDto> Refused(HttpStatusCode status, string message) => new()
        {
            IsSuccess = false,
            StatusCode = status,
            ErrorMessages = { message },
        };

        private void AddReservation(User user, Book book)
        {
            var reservation = new ReservationItem
            {
                BookId = book.BookId,
                Book = book,
                BookIsAvaliableEmailSent = null,
                AvailabilityDate = null, // Will be set after calculation
                UserId = user.Id,
                User = user,
                ReservationDate = DateTime.UtcNow
            };
            user.ReservedBooks.Add(reservation);
            book.Reservations.Add(reservation);
            _dbContext.ReservationItems.Add(reservation);

            // Now update all availability dates, including the new reservation
            _availability.RecalculateAvailabilityDates(book);
        }

        // Takes the user's reservation off the book and moves the queue up, without saving
        private bool RemoveReservation(User user, Book book)
        {
            // Find the reservation item for the given book
            var reservationItem = user.ReservedBooks.FirstOrDefault(r => r.BookId == book.BookId);
            if (reservationItem != null)
            {
                // Remove the reservation from both the user and the book
                user.ReservedBooks.Remove(reservationItem);
                book.Reservations.Remove(reservationItem);
                _dbContext.ReservationItems.Remove(reservationItem);

                // Update all availability dates for remaining reservations
                _availability.RecalculateAvailabilityDates(book);

                return true;
            }

            return false;
        }

        // #155: a friend's request that was queued when the book was lent to someone else (#85 10j) became
        // this reservation, dated with the request's RequestedAt. Leaving the queue withdraws that request,
        // so it shows as Withdrawn in the friend's history. An older Queued row from an earlier loan has
        // another date and stays as it is (the request the queue opened then carried it on). Doesn't save.
        private async Task WithdrawQueuedRequestAsync(string userId, int bookId, DateTime reservedAt)
        {
            var queued = await _dbContext.BorrowRequests.FirstOrDefaultAsync(r =>
                r.BookId == bookId && r.BorrowerId == userId
                && r.Status == BorrowRequestStatus.Queued && r.RequestedAt == reservedAt);
            if (queued == null)
                return;

            queued.Status = BorrowRequestStatus.Withdrawn;
            queued.AnsweredAt = DateTime.UtcNow;
        }

        public async Task<APIResponse<UserDto>> CancelReservationAsync(string userId, int bookId)
        {
            var response = new APIResponse<UserDto>
            {
                IsSuccess = false,
                StatusCode = HttpStatusCode.BadRequest
            };

            var bookResponse = await _bookService.GetBookByIdAsync(bookId);
            var user = await _userRepo.GetByIdAsync<User>(userId);
            var book = bookResponse.Result;



            if (user != null && book != null)
            {
                var reservedAt = user.ReservedBooks.FirstOrDefault(r => r.BookId == book.BookId)?.ReservationDate;
                if (RemoveReservation(user, book))
                {
                    await WithdrawQueuedRequestAsync(user.Id, book.BookId, reservedAt!.Value);

                    // Returned means "recalculate": still checked out while lent, otherwise Reserved if
                    // others are queued, else Available. No history row (#153): a Returned row read as
                    // the book coming back, and ended the borrower's loan in their loan history.
                    _availability.GetBookStatus(book, BookStatusEnum.Returned);

                    await _userRepo.SaveAsync();
                    await _bookRepo.SaveAsync();


                    response.IsSuccess = true;
                    response.StatusCode = HttpStatusCode.OK;
                    response.Result = _mapper.Map<UserDto>(user);
                }
                else
                {
                    response.ErrorMessages.Add("Book not reserved by user.");
                    response.StatusCode = HttpStatusCode.Conflict;
                }
            }
            else
            {
                response.ErrorMessages.Add("User or Book not found.");
                response.StatusCode = HttpStatusCode.NotFound;
            }

            return response;
        }

        // Admins only (BookController). Readers see their own place as MyQueuePosition (#71)
        public async Task<APIResponse<List<BookReservationDto>>> GetBookReservationsAsync(int bookId)
        {
            var response = new APIResponse<List<BookReservationDto>>
            {
                IsSuccess = false,
                StatusCode = HttpStatusCode.BadRequest
            };
            var book = await _bookRepo.GetByIdAsync(bookId);
            if (book != null)
            {
                response.IsSuccess = true;
                response.StatusCode = HttpStatusCode.OK;
                response.Result = await _bookRepo.GetReservationQueueAsync(bookId);
            }
            else
            {
                response.ErrorMessages.Add($"Book {bookId} was not found.");
                response.StatusCode = HttpStatusCode.NotFound;
            }
            return response;
        }
    }
}
