using Microsoft.EntityFrameworkCore;
using NyriaNest.Application.Common;
using NyriaNest.Application.DTOs.Books;
using NyriaNest.Application.DTOs.History;
using NyriaNest.Application.Interfaces;
using NyriaNest.Domain.Entities;
using NyriaNest.Domain.Enums;
using NyriaNest.Domain.Rules;
using NyriaNest.Infrastructure.Data;

namespace NyriaNest.Infrastructure.Repositories
{
    public class BookRepo : IBookRepo
    {

        private readonly AppDbContext _db;
        public BookRepo(AppDbContext db)
        {
            _db = db;
        }

        public async Task CreateBookAsync(Book book)
        {
            await _db.Books.AddAsync(book);
        }

        // Only marks the book for deletion; SaveAsync writes it to the database
        public Task DeleteAsync(Book book)
        {
            _db.Books.Remove(book);
            return Task.CompletedTask;
        }


        public async Task<Book?> GetByIdAsync(int id)
        {
            return await WithDetails(_db.Books).FirstOrDefaultAsync(b => b.BookId == id);
        }

        public async Task<Book?> GetVisibleByIdAsync(int id, string? userId)
        {
            return await WithDetails(_db.Books.Where(BookVisibility.VisibleTo(userId, _db.Friendships)))
                .FirstOrDefaultAsync(b => b.BookId == id);
        }

        private static IQueryable<Book> WithDetails(IQueryable<Book> books) => books
            .Include(b => b.Reviews)
                .ThenInclude(r => r.User)
            .Include(b => b.Reviews)
            .Include(b => b.CheckedOutBy)
                .ThenInclude(c => c!.User)
            .Include(b => b.Reservations)
                .ThenInclude(r => r.User)
            .Include(b => b.Owner)
            .Include(b => b.Genres);

        // With the current loan (and its borrower), for My library's "Lent to …",
        // and the queue, for the friends waiting for it (#153)
        public async Task<List<Book>> GetOwnedByAsync(string ownerId)
        {
            return await _db.Books
                .AsNoTracking()
                .Include(b => b.Owner)
                .Include(b => b.Genres)
                .Include(b => b.CheckedOutBy)
                    .ThenInclude(c => c!.User)
                .Include(b => b.Reservations)
                    .ThenInclude(r => r.User)
                .Where(b => b.OwnerId == ownerId)
                .OrderBy(b => b.Title)
                .ToListAsync();
        }

        // Queried directly: GetByIdAsync doesn't load StatusHistory (#32), and the
        // history can grow long, so it shouldn't come along with every book load
        public async Task<List<StatusHistoryItem>> GetStatusHistoryAsync(int bookId)
        {
            return await _db.StatusHistoryItems
                .AsNoTracking()
                .Include(h => h.Book)
                .Where(h => h.BookId == bookId)
                .OrderByDescending(h => h.Timestamp)
                .ToListAsync();
        }

        public async Task<List<BookReservationDto>> GetReservationQueueAsync(int bookId)
        {
            var queue = await _db.ReservationItems
                .AsNoTracking()
                .Where(r => r.BookId == bookId)
                .OrderBy(r => r.ReservationDate)
                .Select(r => new BookReservationDto
                {
                    ReservationId = r.Id,
                    UserId = r.UserId,
                    UserName = r.User.UserName ?? "",
                    FullName = r.User.FirstName + " " + r.User.LastName,
                    ReservationDate = r.ReservationDate,
                    AvailabilityDate = r.AvailabilityDate,
                })
                .ToListAsync();

            for (var i = 0; i < queue.Count; i++)
                queue[i].QueuePosition = i + 1;
            return queue;
        }

        public async Task<List<LibraryBookDto>> GetLibraryListAsync(string? userId)
        {
            return await _db.Books
                .AsNoTracking()
                // The shared library, my own books and shared friends' books, none marked Lost or Removed
                .Where(BookVisibility.VisibleTo(userId, _db.Friendships))
                .OrderBy(b => b.Title)
                .Select(b => new LibraryBookDto
                {
                    BookId = b.BookId,
                    Title = b.Title,
                    Author = b.Author,
                    Genres = b.Genres.Select(g => g.Genre).OrderBy(g => g).ToList(),
                    Language = b.Language,
                    PublicationYear = b.PublicationYear,
                    BookDescription = b.BookDescription,
                    CoverImagePath = b.CoverImagePath,
                    HasEpub = b.EpubFileKey != null,
                    BookStatus = b.BookStatus,
                    BookType = b.BookType,
                    AvailabilityDate = b.AvailabilityDate,
                    DateAdded = b.DateAdded,
                    IsMine = userId != null && b.OwnerId == userId,
                    IsSharedLibrary = b.OwnerId == null,
                    // #85: the owner's avatar on friends' books (null for the shared library)
                    OwnerName = b.Owner != null ? b.Owner.UserName : null,
                    OwnerProfilePictureUrl = b.Owner != null ? b.Owner.ProfilePictureUrl : null,

                    // #187: the work's numbers, from each reader's latest rating (a reread's
                    // stars replace the first read's). Reviews without stars don't count.
                    RatingCount = b.Work!.Reviews
                        .Count(r => r.Rating != null && !b.Work.Reviews.Any(later => later.UserId == r.UserId && later.Rating != null
                            && (later.CreatedAt > r.CreatedAt || (later.CreatedAt == r.CreatedAt && later.Id > r.Id)))),
                    AverageRating = b.Work!.Reviews
                        .Where(r => r.Rating != null && !b.Work.Reviews.Any(later => later.UserId == r.UserId && later.Rating != null
                            && (later.CreatedAt > r.CreatedAt || (later.CreatedAt == r.CreatedAt && later.Id > r.Id))))
                        .Average(r => (double?)r.Rating),
                    ReservationCount = b.Reservations.Count,

                    ExpectedBackDate = b.CheckedOutBy != null ? b.CheckedOutBy.ReturnDate : null,
                    IsCheckedOutByMe = userId != null && b.CheckedOutBy != null && b.CheckedOutBy.UserId == userId,
                    IsReservedByMe = userId != null && b.Reservations.Any(r => r.UserId == userId),
                    MyReservationAvailableDate = b.Reservations
                        .Where(r => r.UserId == userId)
                        .Select(r => r.AvailabilityDate)
                        .FirstOrDefault(),
                    // The queue is oldest reservation first: my place is the number
                    // of reservations made before mine, plus one
                    MyQueuePosition = b.Reservations
                        .Where(r => r.UserId == userId)
                        .Select(mine => (int?)(b.Reservations.Count(other => other.ReservationDate < mine.ReservationDate) + 1))
                        .FirstOrDefault(),
                    // Only an open request: a finished one is history, and I can ask again
                    MyRequestId = _db.BorrowRequests
                        .Where(r => r.BookId == b.BookId && r.BorrowerId == userId && r.Status == BorrowRequestStatus.Requested)
                        .Select(r => (int?)r.Id)
                        .FirstOrDefault()
                })
                .ToListAsync();
        }

        // Admin catalogue: search, filter, sort and page in the database, then
        // project straight to the DTO so only the needed columns are loaded
        public async Task<PagedResult<AdminBookDto>> GetAdminCatalogueAsync(AdminCatalogueQuery q)
        {
            // Overdue = the due day is before today (#85). A due date is midnight of its day,
            // so comparing with "now" made a book overdue all through its due day.
            var today = DateTime.UtcNow.Date;
            var books = _db.Books.AsNoTracking().AsQueryable();

            if (!string.IsNullOrWhiteSpace(q.Q))
            {
                var term = q.Q.Trim().ToLower();
                books = books.Where(b => b.Title.ToLower().Contains(term) || b.Author.ToLower().Contains(term));
            }
            // #136: one genre chosen; a book has it when it's among the book's genres
            if (q.Genre.HasValue) books = books.Where(b => b.Genres.Any(g => g.Genre == q.Genre.Value));
            if (q.BookType.HasValue) books = books.Where(b => b.BookType == q.BookType.Value);
            if (!string.IsNullOrWhiteSpace(q.OwnerId)) books = books.Where(b => b.OwnerId == q.OwnerId);

            // Status is worked out from loans, reservations and the admin status,
            // the same way GetBookStatus does, rather than trusting the stored BookStatus
            // (Returned and Added are rejected by the service before we get here)
            books = q.Status switch
            {
                // Available is for physical books; an e-book is Ready or NoFile instead (#83)
                BookStatusEnum.Available => books.Where(b => b.BookType != BookTypeEnums.EBook && b.AdminStatus == null && b.BookStatus != BookStatusEnum.Lost &&b.CheckedOutBy == null && !b.Reservations.Any()),
                BookStatusEnum.Ready => books.Where(b => b.BookType == BookTypeEnums.EBook && b.AdminStatus == null && b.BookStatus != BookStatusEnum.Lost &&b.EpubFileKey != null),
                BookStatusEnum.NoFile => books.Where(b => b.BookType == BookTypeEnums.EBook && b.AdminStatus == null && b.BookStatus != BookStatusEnum.Lost &&b.EpubFileKey == null),
                BookStatusEnum.CheckedOut => books.Where(b => b.CheckedOutBy != null),
                BookStatusEnum.Overdue => books.Where(b => b.CheckedOutBy != null && b.CheckedOutBy.ReturnDate < today),
                BookStatusEnum.Reserved => books.Where(b => b.AdminStatus == null && b.BookStatus != BookStatusEnum.Lost &&b.CheckedOutBy == null && b.Reservations.Any()),
                BookStatusEnum.Lost => books.Where(b => b.BookStatus == BookStatusEnum.Lost), // stored, not worked out (#134)
                BookStatusEnum.Removed => books.Where(b => b.AdminStatus == BookStatusEnum.Removed),
                _ => books // no status filter
            };

            // Each sort ends with a unique tie-breaker. Without one, books with the same
            // title can swap places between pages, so one shows up twice and another never.
            books = q.Sort switch
            {
                CatalogueSort.TitleDesc => books.OrderByDescending(b => b.Title).ThenBy(b => b.BookId),
                CatalogueSort.AuthorAsc => books.OrderBy(b => b.Author).ThenBy(b => b.Title).ThenBy(b => b.BookId),
                CatalogueSort.YearDesc => books.OrderByDescending(b => b.PublicationYear).ThenBy(b => b.Title).ThenBy(b => b.BookId),
                CatalogueSort.YearAsc => books.OrderBy(b => b.PublicationYear).ThenBy(b => b.Title).ThenBy(b => b.BookId),
                _ => books.OrderBy(b => b.Title).ThenBy(b => b.BookId), // TitleAsc
            };

            var total = await books.CountAsync();
            var pageSize = Math.Clamp(q.PageSize, 1, 50);
            var page = Math.Max(1, q.Page);

            var items = await books
                .Skip((page - 1) * pageSize)
                .Take(pageSize)
                .Select(b => new AdminBookDto
                {
                    BookId = b.BookId,
                    Title = b.Title,
                    Author = b.Author,
                    CoverImagePath = b.CoverImagePath,
                    Genres = b.Genres.Select(g => g.Genre).OrderBy(g => g).ToList(),
                    Language = b.Language,
                    BookType = b.BookType,
                    PublicationYear = b.PublicationYear,
                    HasEpub = b.EpubFileKey != null,
                    BookStatus = b.BookStatus,
                    IsOverdue = b.CheckedOutBy != null && b.CheckedOutBy.ReturnDate < today,
                    // A loan has a member or a name (#83); a name loan has no user
                    BorrowerName = b.CheckedOutBy != null ? b.CheckedOutBy.BorrowerName ?? b.CheckedOutBy.User!.UserName : null,
                    DueDate = b.CheckedOutBy != null ? b.CheckedOutBy.ReturnDate : null,
                    NextInLineName = b.Reservations.OrderBy(r => r.ReservationDate).Select(r => r.User.UserName).FirstOrDefault(),
                    ExpectedDate = b.Reservations.OrderBy(r => r.ReservationDate).Select(r => r.AvailabilityDate).FirstOrDefault(),
                    AdminStatus = b.AdminStatus,
                    AdminStatusNotes = b.AdminStatusNotes,
                    OwnerId = b.OwnerId,
                    OwnerName = b.Owner != null ? b.Owner.UserName : null,
                })
                .ToListAsync();

            return new PagedResult<AdminBookDto> { Items = items, TotalCount = total, Page = page, PageSize = pageSize };
        }

        public async Task SaveAsync()
        {
            await _db.SaveChangesAsync();
        }

        // Only marks the book as changed; SaveAsync writes it to the database
        public Task UpdateAsync(Book book)
        {
            _db.Books.Update(book);
            return Task.CompletedTask;
        }
    }
}
