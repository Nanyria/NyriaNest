using Microsoft.EntityFrameworkCore;
using NyriaNest.Application.Books;
using NyriaNest.Application.Common;
using NyriaNest.Application.DTOs.Reading;
using NyriaNest.Application.Interfaces;
using NyriaNest.Domain.Entities;
using NyriaNest.Domain.Enums;
using NyriaNest.Domain.Rules;
using System.Net;

namespace NyriaNest.Application.Reading
{
    public interface IReadingProgressService
    {
        Task<APIResponse<bool>> SetStateAsync(int bookId, string userId, ReadingState? state, CancellationToken ct = default);
        Task<APIResponse<ReadingPlaceDto?>> GetPlaceAsync(int bookId, string userId, bool isAdmin, CancellationToken ct = default);
        Task<APIResponse<bool>> SavePlaceAsync(int bookId, string userId, bool isAdmin, SaveReadingPlaceRequest place, CancellationToken ct = default);
        Task<Dictionary<int, MyReading>> GetMineAsync(string? userId, CancellationToken ct = default);
    }

    /// <summary>
    /// A reader's progress with their books (#137, #179), one row per reader and book:
    /// - the state (Not started, Reading, Read), for any book they can see (BookVisibility). No row
    ///   is Not started, and setting Not started is how the state is cleared.
    /// - where they stopped in an e-book, for one they may read (EbookAccess.CanRead, asked through
    ///   the EPUB service so the answers match the read endpoint). Physical books have no place.
    /// The state and the place share the row. Saving a place makes Not started Reading (opening the
    /// book saves one); otherwise neither overwrites the other, and reaching the end never sets Read.
    /// A book that becomes Reading or Read is put on the reader's reading list, if it isn't there
    /// (#64); the reading list keeps it there until it's To read again.
    /// </summary>
    public class ReadingProgressService : IReadingProgressService
    {
        private readonly IAppDbContext _db;
        private readonly IEpubService _epubService;

        public ReadingProgressService(IAppDbContext db, IEpubService epubService)
        {
            _db = db;
            _epubService = epubService;
        }

        public async Task<APIResponse<bool>> SetStateAsync(int bookId, string userId, ReadingState? state, CancellationToken ct = default)
        {
            if (state is null || !Enum.IsDefined(state.Value))
                return Result(HttpStatusCode.BadRequest, "The state must be To read, Reading or Read.");

            // A book you can't see looks missing (#83)
            var visible = await _db.Books.Where(b => b.BookId == bookId)
                .Where(BookVisibility.VisibleTo(userId, _db.Friendships))
                .AnyAsync(ct);
            if (!visible)
                return Result(HttpStatusCode.NotFound, "Book not found.");

            var row = await RowForAsync(bookId, userId, ct);
            await PutOnReadingListIfStartedAsync(row, state.Value, ct);
            row.State = state.Value;
            row.UpdatedAt = DateTime.UtcNow;
            await _db.SaveChangesAsync(ct);
            return Result(HttpStatusCode.NoContent);
        }

        public async Task<APIResponse<ReadingPlaceDto?>> GetPlaceAsync(int bookId, string userId, bool isAdmin, CancellationToken ct = default)
        {
            var access = await _epubService.CheckCanReadAsync(bookId, userId, isAdmin, ct);
            if (access != HttpStatusCode.OK)
                return new APIResponse<ReadingPlaceDto?> { StatusCode = access, ErrorMessages = { AccessMessage(access) } };

            var place = await _db.ReadingProgress.AsNoTracking()
                .Where(p => p.BookId == bookId && p.UserId == userId && p.Cfi != null)
                .Select(p => new ReadingPlaceDto { Cfi = p.Cfi!, Fraction = p.Fraction, UpdatedAt = p.UpdatedAt })
                .FirstOrDefaultAsync(ct);

            return new APIResponse<ReadingPlaceDto?>
            {
                IsSuccess = true,
                StatusCode = place is null ? HttpStatusCode.NoContent : HttpStatusCode.OK,
                Result = place,
            };
        }

        public async Task<APIResponse<bool>> SavePlaceAsync(int bookId, string userId, bool isAdmin, SaveReadingPlaceRequest place,
            CancellationToken ct = default)
        {
            if (string.IsNullOrWhiteSpace(place.Cfi) || place.Cfi.Length > ReadingProgress.CfiMaxLength)
                return Result(HttpStatusCode.BadRequest, $"The place must be a CFI of at most {ReadingProgress.CfiMaxLength} characters.");
            if (place.Fraction is null or < 0 or > 1)
                return Result(HttpStatusCode.BadRequest, "How far into the book must be between 0 and 1.");

            var access = await _epubService.CheckCanReadAsync(bookId, userId, isAdmin, ct);
            if (access != HttpStatusCode.OK)
                return Result(access, AccessMessage(access));

            var row = await RowForAsync(bookId, userId, ct);
            row.Cfi = place.Cfi;
            row.Fraction = place.Fraction;
            // The reader saves the place when the book opens: a book I open is one I'm reading.
            // Read stays Read: only the person reading marks a book Read.
            if (row.State == ReadingState.NotStarted)
            {
                await PutOnReadingListIfStartedAsync(row, ReadingState.Reading, ct);
                row.State = ReadingState.Reading;
            }
            row.UpdatedAt = DateTime.UtcNow;
            await _db.SaveChangesAsync(ct);
            return Result(HttpStatusCode.NoContent);
        }

        /// <summary>
        /// My state and how far I've come, by book id, for the lists, so they don't ask once per book.
        /// A book that isn't in it is Not started with no place. Empty for a visitor.
        /// </summary>
        public async Task<Dictionary<int, MyReading>> GetMineAsync(string? userId, CancellationToken ct = default)
        {
            if (userId is null)
                return [];

            return await _db.ReadingProgress.AsNoTracking()
                .Where(p => p.UserId == userId)
                .ToDictionaryAsync(p => p.BookId, p => new MyReading(p.State, p.Fraction) { UpdatedAt = p.UpdatedAt }, ct);
        }

        /// <summary>My row for the book, added (Not started, no place) when there's none yet. Doesn't save.</summary>
        private async Task<ReadingProgress> RowForAsync(int bookId, string userId, CancellationToken ct)
        {
            var row = await _db.ReadingProgress.FirstOrDefaultAsync(p => p.BookId == bookId && p.UserId == userId, ct);
            if (row is null)
            {
                row = new ReadingProgress { BookId = bookId, UserId = userId };
                _db.ReadingProgress.Add(row);
            }
            return row;
        }

        /// <summary>
        /// #64: when the row's state changes into Reading or Read, the book goes on the reader's reading
        /// list, unless it's there already. Only on the change: saving the place on every page turn
        /// doesn't look again. Call before setting the new state. Doesn't save.
        /// </summary>
        private async Task PutOnReadingListIfStartedAsync(ReadingProgress row, ReadingState newState, CancellationToken ct)
        {
            if (newState == row.State || newState == ReadingState.NotStarted)
                return;
            var onList = await _db.ReadingListItems.AnyAsync(f => f.UserId == row.UserId && f.BookId == row.BookId, ct);
            if (!onList)
                _db.ReadingListItems.Add(new ReadingListItem { UserId = row.UserId, BookId = row.BookId });
        }

        private static string AccessMessage(HttpStatusCode status) =>
            status == HttpStatusCode.Forbidden ? "You can't read this e-book." : "E-book not found.";

        private static APIResponse<bool> Result(HttpStatusCode status, string? error = null)
        {
            var response = new APIResponse<bool> { IsSuccess = error is null, StatusCode = status, Result = error is null };
            if (error is not null)
                response.ErrorMessages.Add(error);
            return response;
        }
    }
}
