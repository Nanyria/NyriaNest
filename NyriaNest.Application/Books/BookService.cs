using AutoMapper;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using NyriaNest.Application.Common;
using NyriaNest.Application.DTOs.Books;
using NyriaNest.Application.DTOs.History;
using NyriaNest.Application.Interfaces;
using NyriaNest.Application.Loans;
using NyriaNest.Application.Notifications;
using NyriaNest.Application.Reading;
using NyriaNest.Domain.Entities;
using NyriaNest.Domain.Enums;
using NyriaNest.Domain.Rules;
using System.Net;


namespace NyriaNest.Application.Books
{
    public interface IBookService
    {
        Task<APIResponse<Book>> GetBookByIdAsync(int id);
        Task<APIResponse<EditBookDto>> GetBookForEditAsync(int id);
        // Accept optional userId of the actor who adds the book
        Task<APIResponse<int>> AddBookAsync(SlimBookDto book, string? userId = null);
        Task<APIResponse<int>> AddEbookAsync(SlimBookDto bookDto, UploadedFile file, CancellationToken ct = default);
        // actorId: who is doing it. When that isn't the book's owner, a reason is required (#83).
        Task<APIResponse<bool>> DeleteBookAsync(int id, string actorId, string? reason = null, bool confirmLent = false);
        Task<APIResponse<bool>> UpdateBookInfoAsync(int id, SlimBookDto bookDto, string actorId, string? reason = null);
        Task<APIResponse<List<StatusHistoryItemDto>>> GetBookHistoryAsync(int bookId);
        Task<APIResponse<List<LibraryBookDto>>> GetLibraryAsync(string? userId, bool isAdmin);
        Task<APIResponse<PagedResult<AdminBookDto>>> GetAdminCatalogueAsync(AdminCatalogueQuery q);
        Task<APIResponse<bool>> SetAdminStatusAsync(int bookId, BookStatusEnum status, string? adminUserId, string? notes);
        Task<APIResponse<bool>> ClearAdminStatusAsync(int bookId, string? adminUserId, string? notes = null);

        // A user's own books (#83). Someone else's book or a shared-library book looks missing (404).
        Task<APIResponse<List<MyBookDto>>> GetOwnBooksAsync(string ownerId);
        Task<APIResponse<MyBookDto>> GetOwnBookAsync(int id, string ownerId);
        Task<APIResponse<int>> AddOwnBookAsync(SlimBookDto bookDto, string ownerId);
        Task<APIResponse<bool>> UpdateOwnBookAsync(int id, string ownerId, SlimBookDto bookDto);
        Task<APIResponse<bool>> DeleteOwnBookAsync(int id, string ownerId, bool confirmLent);
        Task<APIResponse<bool>> MarkOwnBookLostAsync(int id, string ownerId, string? notes,
            bool lostByFriend = false, bool returnedFirst = false);
        Task<APIResponse<bool>> MarkOwnBookFoundAsync(int id, string ownerId);
        Task<APIResponse<List<StatusHistoryItemDto>>> GetOwnBookHistoryAsync(int id, string ownerId);
    }
    public class BookService : IBookService
    {
        private readonly IBookRepo _bookRepo;
        private readonly IMapper _mapper;
        private readonly IUserRepo _userRepo;
        private readonly IAppDbContext _dbContext;
        private readonly IFileStorage _fileStorage;
        private readonly ILogger<BookService> _logger;
        private readonly IEpubService _epubService;
        private readonly IAvailabilityService _availability;
        private readonly INotificationService _notifications;
        private readonly IReadingProgressService _readingProgress;

        public BookService(IBookRepo bookRepo, IMapper mapper, IUserRepo userRepo, IAppDbContext dbContext,
            IFileStorage fileStorage, ILogger<BookService> logger, IEpubService epubService, IAvailabilityService availability,
            INotificationService notifications, IReadingProgressService readingProgress)
        {
            _bookRepo = bookRepo;
            _mapper = mapper;
            _userRepo = userRepo;
            _dbContext = dbContext;
            _fileStorage = fileStorage;
            _logger = logger;
            _epubService = epubService;
            _availability = availability;
            _notifications = notifications;
            _readingProgress = readingProgress;
        }

        public async Task<APIResponse<Book>> GetBookByIdAsync(int id)
        {
            var response = new APIResponse<Book>();

            try
            {
                var book = await _bookRepo.GetByIdAsync(id);
                if (book != null)
                {
                    response.Result = book;
                    response.IsSuccess = true;
                    response.StatusCode = HttpStatusCode.OK;
                }
                else
                {
                    response.IsSuccess = false;
                    response.ErrorMessages.Add("Book not found.");
                    response.StatusCode = HttpStatusCode.NotFound;
                }
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "Could not load book {BookId}.", id);
                response.IsSuccess = false;
                response.ErrorMessages.Add("The book couldn't be loaded.");
                response.StatusCode = HttpStatusCode.InternalServerError;
            }

            return response;
        }

        // For the edit book page (GET api/Book/{id}). GetBookByIdAsync above stays for the
        // services that need the tracked entity (borrow, return, cancel); returning that
        // entity to a client looped for books with reservations (#76).
        public async Task<APIResponse<EditBookDto>> GetBookForEditAsync(int id)
        {
            var response = new APIResponse<EditBookDto>();
            var book = await _bookRepo.GetByIdAsync(id);
            if (book == null)
            {
                response.IsSuccess = false;
                response.ErrorMessages.Add($"Book {id} was not found.");
                response.StatusCode = HttpStatusCode.NotFound;
                return response;
            }

            response.Result = ToEditDto(book);
            response.IsSuccess = true;
            response.StatusCode = HttpStatusCode.OK;
            return response;
        }

        private static EditBookDto ToEditDto(Book book) =>
            WithEditFields(new EditBookDto { Title = book.Title, Author = book.Author }, book);

        // My library also shows where the book is: on the shelf, lent out, or taken down by an admin
        private static MyBookDto ToMyBookDto(Book book) => WithEditFields(new MyBookDto
        {
            Title = book.Title,
            Author = book.Author,
            BookStatus = book.BookStatus,
            AdminStatus = book.AdminStatus,
            LentTo = book.CheckedOutBy == null ? null : book.CheckedOutBy.BorrowerName ?? book.CheckedOutBy.User?.UserName,
            LentToFriend = book.CheckedOutBy != null && book.CheckedOutBy.BorrowerName == null,
            LentOn = book.CheckedOutBy?.CheckOutDate,
            DueDate = book.CheckedOutBy?.ReturnDate,
            ReportedReturnedDate = book.CheckedOutBy?.ReportedReturnedDate,
            RequestedDueDate = book.CheckedOutBy?.RequestedDueDate,
            WaitingFriends = book.Reservations
                .OrderBy(r => r.ReservationDate)
                .Select(r => r.User?.UserName ?? "")
                .ToList(),
            DateAdded = book.DateAdded,
        }, book);

        // Title and Author are required members, so the caller sets them in its initializer
        private static T WithEditFields<T>(T dto, Book book) where T : EditBookDto
        {
            dto.BookId = book.BookId;
            dto.BookDescription = book.BookDescription;
            dto.PublicationYear = book.PublicationYear;
            dto.CoverImagePath = book.CoverImagePath;
            dto.Genres = book.Genres.Select(g => g.Genre).OrderBy(g => g).ToList();
            dto.BookType = book.BookType;
            dto.Language = book.Language;
            dto.HasEpub = book.HasEpub;
            dto.EpubFileName = book.EpubFileName;
            dto.EpubFileSize = book.EpubFileSize;
            dto.OwnerId = book.OwnerId;
            dto.OwnerName = book.Owner?.UserName;
            return dto;
        }

        // Returns the new book's id: the entity itself isn't sent to clients (#76)
        public Task<APIResponse<int>> AddBookAsync(SlimBookDto bookDto, string? userId = null) =>
            CreateBookAsync(bookDto, userId, ownerId: null);

        // ownerId null = a shared-library book
        private async Task<APIResponse<int>> CreateBookAsync(SlimBookDto bookDto, string? userId, string? ownerId)
        {
            var response = new APIResponse<int>
            {
                IsSuccess = false,
                StatusCode = HttpStatusCode.BadRequest
            };

            if (string.IsNullOrEmpty(bookDto.Title))
            {
                response.ErrorMessages.Add("Title must not be empty.");
                return response;
            }

            if (TypeProblem(ownerId, bookDto.BookType) is { } typeProblem)
            {
                response.ErrorMessages.Add(typeProblem);
                return response;
            }

            if (GenreProblem(bookDto.Genres) is { } genreProblem)
            {
                response.ErrorMessages.Add(genreProblem);
                return response;
            }

            try
            {
                var book = new Book
                {
                    Title = bookDto.Title,
                    Author = bookDto.Author,
                    Genres = bookDto.Genres.Select(g => new BookGenre { Genre = g }).ToList(),
                    Language = bookDto.Language,
                    BookDescription = bookDto.BookDescription,
                    PublicationYear = bookDto.PublicationYear,
                    BookType = bookDto.BookType,
                    CoverImagePath = bookDto.CoverImagePath,
                    OwnerId = ownerId,
                    // current live status for the book (what clients should see)
                    BookStatus = BookStatusEnum.Available,
                    AvailabilityDate = DateTime.UtcNow
                };

                // persist book so we have a BookId for history items
                await _bookRepo.CreateBookAsync(book);
                await _bookRepo.SaveAsync();

                // lookup user if provided
                User? user = null;
                if (!string.IsNullOrEmpty(userId))
                {
                    try
                    {
                        user = await _userRepo.GetByIdAsync<User>(userId);
                    }
                    catch
                    {
                        user = null;
                    }
                }

                // record lifecycle: Added -> Available. Keep the book.BookStatus as Available (current).
                var now = DateTime.UtcNow;
                var later = now.AddTicks(1);

                if (user != null)
                {
                    // first: Added (actor)
                    var addedItem = new StatusHistoryItem
                    {
                        UserId = user.Id,
                        BookId = book.BookId,
                        BookStatus = BookStatusEnum.Added,
                        Timestamp = now,
                        Notes = "Added"
                    };
                    // second: Available (current)
                    var availableItem = new StatusHistoryItem
                    {
                        UserId = user.Id,
                        BookId = book.BookId,
                        BookStatus = BookStatusEnum.Available,
                        Timestamp = later,
                        Notes = "Set to Available"
                    };

                    _dbContext.StatusHistoryItems.AddRange(addedItem, availableItem);
                    user.UserHistory.Add(addedItem);
                    user.UserHistory.Add(availableItem);
                    book.StatusHistory.Add(addedItem);
                    book.StatusHistory.Add(availableItem);

                    // persist history
                    await _bookRepo.SaveAsync();
                    await _userRepo.UpdateAsync(user);
                }
                else
                {
                    // no user -> history items with null UserId
                    var addedItem = new StatusHistoryItem
                    {
                        UserId = null,
                        BookId = book.BookId,
                        Book = book,
                        BookStatus = BookStatusEnum.Added,
                        Timestamp = now,
                        Notes = "Added"
                    };
                    var availableItem = new StatusHistoryItem
                    {
                        UserId = null,
                        BookId = book.BookId,
                        Book = book,
                        BookStatus = BookStatusEnum.Available,
                        Timestamp = later,
                        Notes = "Set to Available"
                    };

                    _dbContext.StatusHistoryItems.AddRange(addedItem, availableItem);
                    book.StatusHistory.Add(addedItem);
                    book.StatusHistory.Add(availableItem);

                    await _bookRepo.SaveAsync();
                }

                response.Result = book.BookId;
                response.IsSuccess = true;
                response.StatusCode = HttpStatusCode.Created;
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "Could not add book {Title}.", bookDto.Title);
                response.ErrorMessages.Add("The book couldn't be added.");
                response.StatusCode = HttpStatusCode.InternalServerError;
            }

            return response;
        }
        public async Task<APIResponse<int>> AddEbookAsync(SlimBookDto bookDto, UploadedFile file, CancellationToken ct = default)
        {
            var response = new APIResponse<int>
            {
                IsSuccess = false,
                StatusCode = HttpStatusCode.BadRequest
            };

            // Validate the file before anything is written, so an invalid file never creates a book
            var fileError = await _epubService.ValidateAsync(file, ct);
            if (fileError is not null)
            {
                response.ErrorMessages.Add(fileError);
                return response;
            }

            // This endpoint only creates e-books, whatever the client sent
            bookDto.BookType = BookTypeEnums.EBook;

            // Disposing the transaction without a commit rolls back the book and its history
            await using var transaction = await _dbContext.BeginTransactionAsync(ct);

            var created = await AddBookAsync(bookDto);
            if (!created.IsSuccess)
                return created;

            // Only admins reach this (AdminBooksController), and the new book is in the shared library
            var upload = await _epubService.UploadAsync(created.Result, file, userId: string.Empty, isAdmin: true, ct);
            if (!upload.IsSuccess)
            {
                response.StatusCode = upload.StatusCode;
                response.ErrorMessages.AddRange(upload.ErrorMessages);
                return response;
            }

            try
            {
                await transaction.CommitAsync(ct);
            }
            catch
            {
                // The book is rolled back, so don't leave its file behind
                await _fileStorage.DeleteAsync(upload.Result!, CancellationToken.None);
                throw;
            }

            // created holds the new book's id, and the book now has its EPUB
            return created;
        }
        public async Task<APIResponse<bool>> DeleteBookAsync(int id, string actorId, string? reason = null, bool confirmLent = false)
        {
            var bookToDelete = await _bookRepo.GetByIdAsync(id);
            if (bookToDelete == null)
                return Failure<bool>(HttpStatusCode.NotFound, "Book not found.");

            return await DeleteAsActorAsync(bookToDelete, actorId, reason, confirmLent);
        }

        // The rule goes by actor, not role (#83): an admin who owns the book is just its owner
        private static bool IsSomeoneElses(Book book, string actorId) =>
            book.OwnerId != null && book.OwnerId != actorId;

        private const string ReasonMessage = "Give a reason: this book belongs to someone else.";

        /// <summary>The checks every delete goes through, whoever asks, then the delete itself.</summary>
        private async Task<APIResponse<bool>> DeleteAsActorAsync(Book book, string actorId, string? reason, bool confirmLent)
        {
            var someoneElses = IsSomeoneElses(book, actorId);
            if (someoneElses && string.IsNullOrWhiteSpace(reason))
                return Failure<bool>(HttpStatusCode.BadRequest, ReasonMessage);

            // Lent out: it may be deleted anyway (it came back unmarked, or it's lost or given away),
            // so the client asks and sends confirmLent. #85: a friend's loan too; the friend is told
            // their loan ended (RemoveBookAsync removes the loan after the notifications).
            var loan = book.CheckedOutBy;
            if (loan != null && !confirmLent)
            {
                var borrower = loan.BorrowerName ?? loan.User?.UserName;
                return Failure<bool>(HttpStatusCode.Conflict, loan.BorrowerName != null
                    ? $"This book is marked as lent to {borrower}. Delete it anyway? The loan is removed too."
                    : $"This book is lent to {borrower}. Delete it anyway? The loan ends, and {borrower} is told.");
            }

            var removedReason = book.OwnerId == null ? BookRemovedReason.RemovedFromSharedLibrary
                : someoneElses ? BookRemovedReason.DeletedByAdminFromOwner
                : BookRemovedReason.DeletedByOwner;

            // No history row: the history goes with the book. The owner's notification is the record.
            return await RemoveBookAsync(book, removedReason, someoneElses ? reason!.Trim() : null);
        }

        /// <summary>
        /// Deletes a book that has passed its caller's checks, telling whoever the reason says.
        /// A loan still on the book is removed here (the caller has had it confirmed), after the notifications.
        /// </summary>
        private async Task<APIResponse<bool>> RemoveBookAsync(Book bookToDelete, BookRemovedReason reason, string? details)
        {
            var response = new APIResponse<bool>();

            try
            {
                // Reservations go with the book (decided in #39). Their FK is Restrict,
                // so they have to be removed explicitly, in the same save as the book.
                // The readers are told in the same save (#75), before anything is removed, so the
                // borrower, the queue and the open requests (#85) can still be read.
                await _notifications.NotifyBookRemovedAsync(bookToDelete, reason, details);
                if (bookToDelete.CheckedOutBy is { } loan)
                    _dbContext.CheckOutItems.Remove(loan); // Restrict too; the caller has confirmed it
                _dbContext.ReservationItems.RemoveRange(bookToDelete.Reservations);
                // The requests go by cascade with the book
                await _bookRepo.DeleteAsync(bookToDelete);
                await _bookRepo.SaveAsync();

                // Delete the EPUB only after the book is gone from the database,
                // so a failed DB delete never leaves a book pointing at a missing file
                if (bookToDelete.EpubFileKey is not null)
                {
                    try
                    {
                        await _fileStorage.DeleteAsync(bookToDelete.EpubFileKey);
                    }
                    catch (Exception ex)
                    {
                        // The book is already deleted; a leftover file is harmless, so log instead of failing
                        _logger.LogWarning(ex, "Could not delete EPUB {Key} for deleted book {BookId}.", bookToDelete.EpubFileKey, bookToDelete.BookId);
                    }
                }

                // The same for an uploaded cover (#37); a pasted URL has no file
                if (bookToDelete.CoverImageKey is not null)
                {
                    try
                    {
                        await _fileStorage.DeleteAsync(bookToDelete.CoverImageKey);
                    }
                    catch (Exception ex)
                    {
                        _logger.LogWarning(ex, "Could not delete cover {Key} for deleted book {BookId}.", bookToDelete.CoverImageKey, bookToDelete.BookId);
                    }
                }

                // No entity in the response: it's deleted, and its navigations would loop
                response.Result = true;
                response.IsSuccess = true;
                response.StatusCode = HttpStatusCode.OK;
            }
            catch (Exception ex)
            {
                // Log the real error; the client only gets a plain message, never
                // EF's internal text about the data model
                _logger.LogError(ex, "Could not delete book {BookId}.", bookToDelete.BookId);
                response.ErrorMessages.Add("The book couldn't be deleted.");
                response.StatusCode = HttpStatusCode.InternalServerError;
            }

            return response;
        }

        private static APIResponse<T> Failure<T>(HttpStatusCode status, string message) => new()
        {
            IsSuccess = false,
            StatusCode = status,
            ErrorMessages = { message },
        };

        // ---- A user's own books (#83) ----

        // Own books are physical books or e-books (#87); audiobooks aren't in the app
        private static bool OwnersCanHave(BookTypeEnums type) =>
            type is BookTypeEnums.Paperback or BookTypeEnums.Hardcover or BookTypeEnums.EBook;

        private const string OwnTypeMessage = "Your own books can be paperbacks, hardcovers or e-books.";
        private const string SharedLibraryTypeMessage = "The shared library has e-books only.";

        // Which types a book may have depends on the book, not on who adds or edits it:
        // the shared library has e-books only (ADR 0004), an owned book what owners can have.
        // Null when the type is fine.
        private static string? TypeProblem(string? ownerId, BookTypeEnums type) => ownerId == null
            ? (type == BookTypeEnums.EBook ? null : SharedLibraryTypeMessage)
            : (OwnersCanHave(type) ? null : OwnTypeMessage);

        // #136: a book has 1 to 4 genres, each one from the list (not None) and each once.
        // Null when they're fine.
        private const int MaxGenres = 4;

        private static string? GenreProblem(List<GenreEnums>? genres) =>
            genres is null || genres.Count == 0 ? "Choose at least one genre."
            : genres.Count > MaxGenres ? $"A book can have at most {MaxGenres} genres."
            : genres.Any(g => g == GenreEnums.None || !Enum.IsDefined(g)) ? "Choose genres from the list."
            : genres.Distinct().Count() != genres.Count ? "Each genre can be chosen once."
            : null;

        // Someone else's book and a shared-library book both look missing
        private async Task<Book?> GetOwnAsync(int id, string ownerId)
        {
            var book = await _bookRepo.GetByIdAsync(id);
            return book?.OwnerId == ownerId ? book : null;
        }

        public async Task<APIResponse<List<MyBookDto>>> GetOwnBooksAsync(string ownerId)
        {
            var books = await _bookRepo.GetOwnedByAsync(ownerId);
            var result = books.Select(ToMyBookDto).ToList();
            var mine = await _readingProgress.GetMineAsync(ownerId);
            foreach (var book in result)
                (book.ReadingState, book.ReadingFraction) = mine.GetValueOrDefault(book.BookId);
            return new APIResponse<List<MyBookDto>>
            {
                IsSuccess = true,
                StatusCode = HttpStatusCode.OK,
                Result = result,
            };
        }

        // The owner sees the whole history, admins' changes included (that's what their reason is for)
        public async Task<APIResponse<List<StatusHistoryItemDto>>> GetOwnBookHistoryAsync(int id, string ownerId)
        {
            if (await GetOwnAsync(id, ownerId) == null)
                return Failure<List<StatusHistoryItemDto>>(HttpStatusCode.NotFound, "Book not found.");

            return await GetBookHistoryAsync(id);
        }

        public async Task<APIResponse<MyBookDto>> GetOwnBookAsync(int id, string ownerId)
        {
            var book = await GetOwnAsync(id, ownerId);
            if (book == null)
                return Failure<MyBookDto>(HttpStatusCode.NotFound, "Book not found.");

            return new APIResponse<MyBookDto>
            {
                IsSuccess = true,
                StatusCode = HttpStatusCode.OK,
                Result = ToMyBookDto(book),
            };
        }

        // The type is checked in CreateBookAsync / UpdateBookInfoAsync (TypeProblem)
        public async Task<APIResponse<int>> AddOwnBookAsync(SlimBookDto bookDto, string ownerId)
        {
            // The owner is also the one who added it, in the history
            var response = await CreateBookAsync(bookDto, userId: ownerId, ownerId: ownerId);
            if (!response.IsSuccess)
                return response;

            // #189: the friends who can see it and turned this on are told. The book is saved
            // already, so a failure here is logged and doesn't undo adding it.
            try
            {
                await _notifications.NotifyFriendAddedBookAsync(response.Result);
                await _dbContext.SaveChangesAsync();
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "Couldn't tell the friends about book {BookId}", response.Result);
            }
            return response;
        }

        public async Task<APIResponse<bool>> UpdateOwnBookAsync(int id, string ownerId, SlimBookDto bookDto)
        {
            if (await GetOwnAsync(id, ownerId) == null)
                return Failure<bool>(HttpStatusCode.NotFound, "Book not found.");

            return await UpdateBookInfoAsync(id, bookDto, actorId: ownerId);
        }

        public async Task<APIResponse<bool>> DeleteOwnBookAsync(int id, string ownerId, bool confirmLent)
        {
            var book = await GetOwnAsync(id, ownerId);
            if (book == null)
                return Failure<bool>(HttpStatusCode.NotFound, "Book not found.");

            return await DeleteAsActorAsync(book, ownerId, reason: null, confirmLent);
        }

        // #134: the owner marks their own book lost; the note is optional, so it's one click
        public async Task<APIResponse<bool>> MarkOwnBookLostAsync(int id, string ownerId, string? notes,
            bool lostByFriend = false, bool returnedFirst = false)
        {
            var book = await GetOwnAsync(id, ownerId);
            if (book == null)
                return Failure<bool>(HttpStatusCode.NotFound, "Book not found.");
            // Removed is the admin's, and the owner can't change it
            if (book.AdminStatus != null)
                return Failure<bool>(HttpStatusCode.BadRequest, "An admin has removed this book.");
            if (!Lending.IsLendable(book.BookType))
                return Failure<bool>(HttpStatusCode.BadRequest, Lending.CantBeLostMessage);
            // The friend didn't lose a book that had come back
            if (lostByFriend && returnedFirst)
                return Failure<bool>(HttpStatusCode.BadRequest, "A book that was returned first wasn't lost by the friend.");

            await MarkLostAsync(book, ownerId, notes, lostByFriend, returnedFirst, adminReason: null);
            await _bookRepo.UpdateAsync(book);
            await _bookRepo.SaveAsync();

            return new APIResponse<bool> { Result = true, IsSuccess = true, StatusCode = HttpStatusCode.OK };
        }

        /// <summary>
        /// Marks a book Lost (#134), for its owner or an admin. A lent book can get lost too, and that doesn't
        /// make it returned: the loan ends, whether a friend or a name has it, even if the friend reported it
        /// returned. Who had it goes in the history; on the shelf both boxes are ignored. Everyone involved is
        /// told, then what they had with the book goes. adminReason: an admin on someone else's book; the owner
        /// is told why. Doesn't save.
        /// </summary>
        private async Task MarkLostAsync(Book book, string actorId, string? notes, bool lostByFriend, bool returnedFirst,
            string? adminReason, bool byAdmin = false)
        {
            // An admin on someone else's book says so: the owner reads this history (#93)
            var lostNote = adminReason is null ? "Lost" : "Marked lost by an admin";
            if (book.CheckedOutBy is { } loan)
            {
                var borrower = loan.BorrowerName
                    ?? loan.User?.UserName
                    ?? (await _userRepo.GetByIdAsync<User>(loan.UserId!))?.UserName
                    ?? "";
                if (returnedFirst)
                {
                    // For the friend it was a normal return: worded and confirmed as one. The queue doesn't
                    // open, since the book is lost right after. The loan ends first, so they aren't also
                    // told it's lost.
                    await AddHistoryByAsync(actorId, book, BookStatusEnum.Returned, $"Returned by {borrower}");
                    if (loan.UserId != null)
                        _notifications.NotifyReturnConfirmed(loan.UserId, book,
                            (await _userRepo.GetByIdAsync<User>(book.OwnerId!))?.UserName ?? "");
                    EndLoan(book, loan);
                }
                else if (adminReason is not null)
                    lostNote += $" while lent to {borrower}";
                else
                    lostNote = lostByFriend ? $"Lost by {borrower}" : $"Lost while lent to {borrower}";
            }
            if (!string.IsNullOrWhiteSpace(notes))
                lostNote += $": {notes.Trim()}";

            book.BookStatus = BookStatusEnum.Lost;
            await AddHistoryByAsync(actorId, book, BookStatusEnum.Lost, lostNote);

            // Everyone involved is told once, owner excluded, a friend who still has it too ("your loan
            // was cancelled"), so that's before the loan ends. Then what they had with the book goes.
            if (byAdmin)
                await _notifications.NotifyBookTakenDownAsync(book, BookStatusEnum.Lost, adminReason);
            else
                await _notifications.NotifyBookMarkedLostAsync(book);
            if (book.CheckedOutBy is { } stillLent)
                EndLoan(book, stillLent);
            await TakeOutOfCirculationAsync(book);
        }
        // #134: the owner found their lost book again, whoever marked it lost
        public async Task<APIResponse<bool>> MarkOwnBookFoundAsync(int id, string ownerId)
        {
            var book = await GetOwnAsync(id, ownerId);
            if (book == null)
                return Failure<bool>(HttpStatusCode.NotFound, "Book not found.");
            // Removed is the admin's, and the owner can't change it
            if (book.AdminStatus != null)
                return Failure<bool>(HttpStatusCode.BadRequest, "An admin has removed this book.");
            if (book.BookStatus != BookStatusEnum.Lost)
                return Failure<bool>(HttpStatusCode.BadRequest, "This book isn't lost.");

            // Recalculating keeps Lost, so it's lifted first: then Available, or Reserved if anyone is queued
            book.BookStatus = BookStatusEnum.Available;
            _availability.RecalculateBookStatus(book);
            await AddHistoryByAsync(ownerId, book, book.BookStatus, "Found again");
            await _bookRepo.UpdateAsync(book);
            await _bookRepo.SaveAsync();

            return new APIResponse<bool> { Result = true, IsSuccess = true, StatusCode = HttpStatusCode.OK };
        }

        public async Task<APIResponse<bool>> UpdateBookInfoAsync(int id, SlimBookDto updatedBook, string actorId, string? reason = null)
        {
            var response = new APIResponse<bool>
            {
                IsSuccess = false,
                StatusCode = HttpStatusCode.BadRequest
            };

            try
            {
                var existingBook = await _bookRepo.GetByIdAsync(id);
                if (existingBook != null)
                {
                    if (TypeProblem(existingBook.OwnerId, updatedBook.BookType) is { } typeProblem)
                    {
                        response.ErrorMessages.Add(typeProblem);
                        return response;
                    }

                    if (GenreProblem(updatedBook.Genres) is { } genreProblem)
                    {
                        response.ErrorMessages.Add(genreProblem);
                        return response;
                    }

                    var someoneElses = IsSomeoneElses(existingBook, actorId);
                    if (someoneElses && string.IsNullOrWhiteSpace(reason))
                    {
                        response.ErrorMessages.Add(ReasonMessage);
                        return response;
                    }

                    // The edit page always sends every field, so assign them as they are.
                    // That way a description or cover can be cleared.
                    existingBook.Title = updatedBook.Title.Trim();
                    existingBook.Author = updatedBook.Author.Trim();
                    // The genres sent replace the old ones. Rows that stay are kept, so the same
                    // (BookId, Genre) key is never removed and added again in one save (#136)
                    existingBook.Genres.RemoveAll(g => !updatedBook.Genres.Contains(g.Genre));
                    foreach (var genre in updatedBook.Genres.Where(g => existingBook.Genres.All(e => e.Genre != g)))
                        existingBook.Genres.Add(new BookGenre { Genre = genre });
                    existingBook.Language = updatedBook.Language;
                    existingBook.PublicationYear = updatedBook.PublicationYear;
                    existingBook.BookDescription = string.IsNullOrWhiteSpace(updatedBook.BookDescription) ? null : updatedBook.BookDescription.Trim();
                    existingBook.BookType = updatedBook.BookType;
                    // A cover is a pasted URL or an upload (#37). Sending back the current URL keeps
                    // the upload; anything else replaces it, and only this book's own file is deleted.
                    var newCover = string.IsNullOrWhiteSpace(updatedBook.CoverImagePath) ? null : updatedBook.CoverImagePath.Trim();
                    string? droppedCoverKey = null;
                    if (newCover != existingBook.CoverImagePath && existingBook.CoverImageKey is not null)
                    {
                        droppedCoverKey = existingBook.CoverImageKey;
                        existingBook.CoverImageKey = null;
                    }
                    existingBook.CoverImagePath = newCover;

                    // Only e-books can have an EPUB, so changing the type drops the file.
                    // The edit page warns the admin before saving.
                    string? droppedEpubKey = null;
                    if (existingBook.BookType != BookTypeEnums.EBook && existingBook.EpubFileKey is not null)
                    {
                        droppedEpubKey = existingBook.EpubFileKey;
                        existingBook.EpubFileKey = null;
                        existingBook.EpubFileName = null;
                        existingBook.EpubFileSize = null;
                    }

                    // Someone else changing a book is recorded; the owner's own edits aren't (#83)
                    if (someoneElses)
                    {
                        _dbContext.StatusHistoryItems.Add(new StatusHistoryItem
                        {
                            UserId = actorId,
                            BookId = existingBook.BookId,
                            BookStatus = existingBook.BookStatus,
                            Timestamp = DateTime.UtcNow,
                            Notes = $"Edited by an admin: {reason!.Trim()}",
                        });
                        // ...and the owner is told why, as for an admin's other changes (#93)
                        _notifications.NotifyOwnerOfAdminEdit(existingBook, reason.Trim());
                    }

                    await _bookRepo.SaveAsync();

                    // As in DeleteBookAsync: remove the file only once the database no longer points at it
                    if (droppedEpubKey is not null)
                    {
                        try
                        {
                            await _fileStorage.DeleteAsync(droppedEpubKey);
                        }
                        catch (Exception ex)
                        {
                            _logger.LogWarning(ex, "Could not delete EPUB {Key} after book {BookId} stopped being an e-book.", droppedEpubKey, id);
                        }
                    }

                    // An upload replaced by a pasted URL or cleared: its file goes too
                    if (droppedCoverKey is not null)
                    {
                        try
                        {
                            await _fileStorage.DeleteAsync(droppedCoverKey);
                        }
                        catch (Exception ex)
                        {
                            _logger.LogWarning(ex, "Could not delete cover {Key} after book {BookId} got another cover.", droppedCoverKey, id);
                        }
                    }

                    // No entity in the response: with reservations its navigations loop.
                    // The edit page only needs to know that it was saved.
                    response.Result = true;
                    response.IsSuccess = true;
                    response.StatusCode = HttpStatusCode.OK;
                }
                else
                {
                    response.ErrorMessages.Add("Book not found.");
                    response.StatusCode = HttpStatusCode.NotFound;
                }
            }
            catch (Exception ex)
            {
                // As in DeleteBookAsync: log the real error, give the client a plain message
                _logger.LogError(ex, "Could not update book {BookId}.", id);
                response.ErrorMessages.Add("The book couldn't be saved.");
                response.StatusCode = HttpStatusCode.InternalServerError;
            }

            return response;
        }
        public async Task<APIResponse<List<StatusHistoryItemDto>>> GetBookHistoryAsync(int bookId)
        {
            var response = new APIResponse<List<StatusHistoryItemDto>>
            {
                IsSuccess = false,
                StatusCode = HttpStatusCode.BadRequest
            };
            var book = await _bookRepo.GetByIdAsync(bookId);
            if (book != null)
            {
                var history = await _bookRepo.GetStatusHistoryAsync(bookId);
                response.IsSuccess = true;
                response.StatusCode = HttpStatusCode.OK;
                response.Result = _mapper.Map<List<StatusHistoryItemDto>>(history);
            }
            else
            {
                response.ErrorMessages.Add($"Book {bookId} was not found.");
                response.StatusCode = HttpStatusCode.NotFound;
            }
            return response;
        }
        public async Task<APIResponse<List<LibraryBookDto>>> GetLibraryAsync(string? userId, bool isAdmin)
        {
            var response = new APIResponse<List<LibraryBookDto>>();
            try
            {
                var books = await _bookRepo.GetLibraryListAsync(userId);
                // #87: the same answers as the download endpoint gives (EbookAccess).
                // Every book in the list is visible to me; a visitor reads nothing.
                foreach (var book in userId == null ? [] : books)
                {
                    var facts = new EbookFacts(book.BookType, book.HasEpub, book.IsMine, book.IsSharedLibrary,
                        VisibleToMe: true, IsAdmin: isAdmin);
                    book.CanRead = EbookAccess.CanRead(facts);
                    book.CanDownload = EbookAccess.CanDownload(facts);
                }
                // #137, #179: my state and how far I've come, in one query for the whole list
                var mine = await _readingProgress.GetMineAsync(userId);
                foreach (var book in books)
                    (book.ReadingState, book.ReadingFraction) = mine.GetValueOrDefault(book.BookId);
                response.Result = books;
                response.IsSuccess = true;
                response.StatusCode = HttpStatusCode.OK;
            }
            catch (Exception ex)
            {
                response.IsSuccess = false;
                response.StatusCode = HttpStatusCode.InternalServerError;
                response.ErrorMessages.Add(ex.Message);
            }
            return response;
        }

        public async Task<APIResponse<PagedResult<AdminBookDto>>> GetAdminCatalogueAsync(AdminCatalogueQuery q)
        {
            var response = new APIResponse<PagedResult<AdminBookDto>>();

            // Returned and Added are momentary events, not states a book stays in,
            // so filtering by them would silently match nothing useful
            if (q.Status is BookStatusEnum.Returned or BookStatusEnum.Added)
            {
                response.IsSuccess = false;
                response.StatusCode = HttpStatusCode.BadRequest;
                response.ErrorMessages.Add($"Can't filter by {q.Status}.");
                return response;
            }

            try
            {
                response.Result = await _bookRepo.GetAdminCatalogueAsync(q);
                response.IsSuccess = true;
                response.StatusCode = HttpStatusCode.OK;
            }
            catch (Exception ex)
            {
                // Log the details, but don't send exception text to the client
                _logger.LogError(ex, "Failed to load admin catalogue");
                response.IsSuccess = false;
                response.StatusCode = HttpStatusCode.InternalServerError;
                response.ErrorMessages.Add("Could not load the catalogue.");
            }
            return response;
        }

        public async Task<APIResponse<bool>> SetAdminStatusAsync(int bookId, BookStatusEnum status, string? adminUserId, string? notes)
        {
            var response = new APIResponse<bool> { IsSuccess = false, StatusCode = HttpStatusCode.BadRequest };

            if (status is not (BookStatusEnum.Lost or BookStatusEnum.Removed))
            {
                response.ErrorMessages.Add("Admins can only set Lost or Removed.");
                return response;
            }

            var book = await _bookRepo.GetByIdAsync(bookId);
            if (book == null)
            {
                response.StatusCode = HttpStatusCode.NotFound;
                response.ErrorMessages.Add("Book not found.");
                return response;
            }
            // The shared library is e-books only (ADR 0004), and an e-book can't go missing
            if (status == BookStatusEnum.Lost && book.OwnerId == null)
            {
                response.ErrorMessages.Add("E-books can't be lost.");
                return response;
            }
            // Someone else's book: the notes are the reason, and the owner is told (#83)
            var someoneElses = IsSomeoneElses(book, adminUserId ?? "");
            if (someoneElses && string.IsNullOrWhiteSpace(notes))
            {
                response.ErrorMessages.Add(ReasonMessage);
                return response;
            }
            var ownerReason = someoneElses ? notes!.Trim() : null;
            if (status == BookStatusEnum.Lost)
            {
                // Lost is the book's own status, not an admin status, and follows the owner's rule (#134):
                // a loan ends whoever has it, and the reason is the history note
                await MarkLostAsync(book, adminUserId ?? "", notes, lostByFriend: false, returnedFirst: false,
                    ownerReason, byAdmin: true);
            }
            else
            {
                // Removed, lent to a friend: they still hold it, so the return is confirmed first, by the owner
                // or an admin on their behalf (#85); taking it down isn't a way to end a loan.
                // Lent to a name: the loan is only the owner's note of who has it, so it stays and
                // the book is lent as before after a restore (#83).
                if (book.CheckedOutBy is { BorrowerName: null })
                {
                    response.ErrorMessages.Add("This book is checked out. Return it first.");
                    return response;
                }
                book.AdminStatus = status;
                book.AdminStatusSetAt = DateTime.UtcNow;
                book.AdminStatusNotes = notes;
                _availability.GetBookStatus(book, status);
                // On someone else's book the owner reads this history, so it says an admin did it (#93)
                await AddHistoryByAsync(adminUserId, book, status,
                    ownerReason is null ? notes : $"Removed by an admin: {ownerReason}");

                // Readers are told what a delete would tell them, then their reservations and favorites go,
                // all in the same save. A restore doesn't bring them back.
                await _notifications.NotifyBookTakenDownAsync(book, status, ownerReason);
                await TakeOutOfCirculationAsync(book);
            }

            await _bookRepo.UpdateAsync(book);
            await _bookRepo.SaveAsync();

            response.Result = true; // not the entity: it loops for books with reservations (#76)
            response.IsSuccess = true;
            response.StatusCode = HttpStatusCode.OK;
            return response;
        }

        public async Task<APIResponse<bool>> ClearAdminStatusAsync(int bookId, string? adminUserId, string? notes = null)
        {
            var response = new APIResponse<bool> { IsSuccess = false, StatusCode = HttpStatusCode.NotFound };
            var book = await _bookRepo.GetByIdAsync(bookId);
            if (book == null) { response.ErrorMessages.Add("Book not found."); return response; }

            // Nothing to restore: no history row and no message to the owner (#93)
            if (book.AdminStatus == null && book.BookStatus != BookStatusEnum.Lost)
                return Failure<bool>(HttpStatusCode.BadRequest, "The book isn't removed or lost.");

            // Someone else's book: the notes are the reason, and the owner is told (#83)
            var someoneElses = IsSomeoneElses(book, adminUserId ?? "");
            if (someoneElses && string.IsNullOrWhiteSpace(notes))
                return Failure<bool>(HttpStatusCode.BadRequest, ReasonMessage);
            var reason = string.IsNullOrWhiteSpace(notes) ? null : notes.Trim();

            // A restore lifts Removed if it's set, else Lost (#134): a book that is both stays Lost.
            // Recalculating keeps Lost, so it's lifted here first.
            if (book.AdminStatus == null && book.BookStatus == BookStatusEnum.Lost)
                book.BookStatus = BookStatusEnum.Available;
            book.AdminStatus = null;
            book.AdminStatusSetAt = null;
            book.AdminStatusNotes = null;
            _availability.RecalculateBookStatus(book);

            await AddHistoryByAsync(adminUserId, book, book.BookStatus,
                reason is null ? "Restored by an admin" : $"Restored by an admin: {reason}");
            if (someoneElses)
                _notifications.NotifyOwnerOfAdminRestore(book, reason!);
            await _bookRepo.UpdateAsync(book);
            await _bookRepo.SaveAsync();

            response.Result = true; // not the entity: it loops for books with reservations (#76)
            response.IsSuccess = true;
            response.StatusCode = HttpStatusCode.OK;
            return response;
        }

        /// <summary>
        /// A book that is Lost or Removed: its reservations and favorites go and its open requests are
        /// cancelled, once those people have been told. Finished requests stay as the record. Found again
        /// or restored doesn't bring them back. Doesn't save.
        /// </summary>
        private async Task TakeOutOfCirculationAsync(Book book)
        {
            _dbContext.ReservationItems.RemoveRange(book.Reservations);
            _dbContext.ReadingListItems.RemoveRange(
                await _dbContext.ReadingListItems.Where(f => f.BookId == book.BookId).ToListAsync());

            var openRequests = await _dbContext.BorrowRequests
                .Where(r => r.BookId == book.BookId && r.Status == BorrowRequestStatus.Requested)
                .ToListAsync();
            foreach (var request in openRequests)
            {
                request.Status = BorrowRequestStatus.Cancelled;
                request.AnsweredAt = DateTime.UtcNow;
            }
        }

        private void EndLoan(Book book, CheckedOutItem loan)
        {
            _dbContext.CheckOutItems.Remove(loan);
            book.CheckedOutBy = null;
        }

        private async Task AddHistoryByAsync(string? adminUserId, Book book, BookStatusEnum status, string? notes)
        {
            if (string.IsNullOrEmpty(adminUserId)) return;
            var admin = await _userRepo.GetByIdAsync<User>(adminUserId);
            if (admin != null) _availability.AddStatusHistoryItem(admin, book, status, notes);
        }

    }
}
