using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using NyriaNest.Application.Common;
using NyriaNest.Application.DTOs.Books;
using NyriaNest.Application.Interfaces;
using NyriaNest.Domain.Entities;
using NyriaNest.Domain.Enums;
using NyriaNest.Domain.Rules;
using System.Net;
using System.Text;

namespace NyriaNest.Application.Books
{
    public record EpubDownload(Stream Content, string FileName);

    public interface IEpubService
    {
        Task<string?> ValidateAsync(UploadedFile? file, CancellationToken ct = default);
        Task<APIResponse<string>> UploadAsync(int bookId, UploadedFile file, string userId, bool isAdmin, CancellationToken ct = default);
        Task<APIResponse<bool>> DeleteAsync(int bookId, string userId, bool isAdmin, CancellationToken ct = default);
        Task<(HttpStatusCode Status, EpubDownload? Download)> GetForUserAsync(int bookId, string userId, bool isAdmin, CancellationToken ct = default);
        Task<(HttpStatusCode Status, EpubDownload? Download)> GetForReadingAsync(int bookId, string userId, bool isAdmin, CancellationToken ct = default);
        Task<HttpStatusCode> CheckCanReadAsync(int bookId, string userId, bool isAdmin, CancellationToken ct = default);
        Task<APIResponse<EbookStorageDto>> GetStorageAsync(string userId, CancellationToken ct = default);
    }

    public class EpubService : IEpubService
    {
        // What an upload request may be at most; Ebooks:MaxFileSizeMb sets the real limit below it,
        // so a slightly too large file gets the service's message instead of a bare 413.
        public const long UploadCeiling = 100L * 1024 * 1024; // 100 MB

        // An EPUB is a ZIP whose first entry must be an uncompressed file called "mimetype"
        // containing "application/epub+zip". Checking this stops renamed non-EPUB files.
        private static readonly byte[] EpubSignature = Encoding.ASCII.GetBytes("mimetypeapplication/epub+zip");

        private readonly IAppDbContext _db;
        private readonly IFileStorage _storage;
        private readonly ILogger<EpubService> _logger;
        private readonly EbookOptions _options;

        public EpubService(IAppDbContext db, IFileStorage storage, ILogger<EpubService> logger, IOptions<EbookOptions> options)
        {
            _db = db;
            _storage = storage;
            _logger = logger;
            _options = options.Value;
        }

        /// <summary>Returns an error message, or null if the file is a valid EPUB.</summary>
        public async Task<string?> ValidateAsync(UploadedFile? file, CancellationToken ct = default)
        {
            if (file is null || file.Length == 0)
                return "No file was uploaded.";
            if (file.Length > Math.Min(_options.MaxFileSizeBytes, UploadCeiling))
                return $"The file is larger than {_options.MaxFileSizeMb} MB.";
            if (!Path.GetExtension(file.FileName).Equals(".epub", StringComparison.OrdinalIgnoreCase))
                return "Only .epub files are allowed.";
            if (!await LooksLikeEpubAsync(file, ct))
                return "The file is not a valid EPUB.";
            return null;
        }

        public async Task<APIResponse<string>> UploadAsync(int bookId, UploadedFile file, string userId, bool isAdmin, CancellationToken ct = default)
        {
            var response = new APIResponse<string>();

            var book = await _db.Books.FirstOrDefaultAsync(b => b.BookId == bookId, ct);
            if (book is null)
                return Fail(response, HttpStatusCode.NotFound, $"Book {bookId} was not found.");
            if (await ChangeRefusedAsync(book, userId, isAdmin, ct) is { } refused)
                return Fail(response, refused, refused == HttpStatusCode.NotFound ? $"Book {bookId} was not found." : NotYoursMessage);

            var fileError = await ValidateAsync(file, ct);
            if (fileError is not null)
                return Fail(response, HttpStatusCode.BadRequest, fileError);
            if (book.BookType != BookTypeEnums.EBook)
                return Fail(response, HttpStatusCode.BadRequest, "Only e-books can have an EPUB file.");

            // #87: an owner's files together stay under the limit; the file being replaced doesn't count
            if (book.OwnerId is not null)
            {
                var usedByOthers = await _db.Books
                    .Where(b => b.OwnerId == book.OwnerId && b.BookId != bookId)
                    .SumAsync(b => b.EpubFileSize ?? 0, ct);
                if (usedByOthers + file.Length > _options.StorageLimitBytes)
                    return Fail(response, HttpStatusCode.BadRequest,
                        $"Your e-books can take up at most {_options.StorageLimitMb} MB together. Remove or replace one to make room.");
            }

            var newKey = $"{bookId}/{Guid.NewGuid():N}.epub";
            await using (var stream = file.OpenReadStream())
            {
                await _storage.SaveAsync(stream, newKey, ct);
            }

            var oldKey = book.EpubFileKey;
            book.EpubFileKey = newKey;
            book.EpubFileName = TrimFileName(Path.GetFileName(file.FileName));
            book.EpubFileSize = file.Length;

            try
            {
                await _db.SaveChangesAsync(ct);
            }
            catch
            {
                // Don't leave an orphaned file behind if the database update fails
                await _storage.DeleteAsync(newKey, CancellationToken.None);
                throw;
            }

            if (oldKey is not null)
                await _storage.DeleteAsync(oldKey, ct);

            response.IsSuccess = true;
            response.StatusCode = HttpStatusCode.OK;
            response.Result = newKey;
            return response;
        }

        public async Task<APIResponse<bool>> DeleteAsync(int bookId, string userId, bool isAdmin, CancellationToken ct = default)
        {
            var response = new APIResponse<bool>();

            var book = await _db.Books.FirstOrDefaultAsync(b => b.BookId == bookId, ct);
            if (book is null)
                return Fail(response, HttpStatusCode.NotFound, $"Book {bookId} was not found.");
            if (await ChangeRefusedAsync(book, userId, isAdmin, ct) is { } refused)
                return Fail(response, refused, refused == HttpStatusCode.NotFound ? $"Book {bookId} was not found." : NotYoursMessage);
            if (book.EpubFileKey is null)
                return Fail(response, HttpStatusCode.NotFound, "This book has no EPUB file.");

            await _storage.DeleteAsync(book.EpubFileKey, ct);
            book.EpubFileKey = null;
            book.EpubFileName = null;
            book.EpubFileSize = null;
            await _db.SaveChangesAsync(ct);

            response.IsSuccess = true;
            response.StatusCode = HttpStatusCode.OK;
            response.Result = true;
            return response;
        }

        public Task<(HttpStatusCode Status, EpubDownload? Download)> GetForUserAsync(
            int bookId, string userId, bool isAdmin, CancellationToken ct = default) =>
            OpenFileAsync(bookId, userId, isAdmin, EbookAccess.CanDownload, ct);

        /// <summary>The file for the in-app reader (#27): anyone who <see cref="EbookAccess.CanRead"/>.</summary>
        public Task<(HttpStatusCode Status, EpubDownload? Download)> GetForReadingAsync(
            int bookId, string userId, bool isAdmin, CancellationToken ct = default) =>
            OpenFileAsync(bookId, userId, isAdmin, EbookAccess.CanRead, ct);

        /// <summary>
        /// Whether the user may read the e-book in the app, with the answers the read endpoint gives:
        /// OK, 404 for a book they can't see or without a file, 403 for an admin on a member's e-book.
        /// The place in the book (#179) asks here, so it can't disagree with reading the file.
        /// </summary>
        public async Task<HttpStatusCode> CheckCanReadAsync(int bookId, string userId, bool isAdmin, CancellationToken ct = default) =>
            (await CheckAccessAsync(bookId, userId, isAdmin, EbookAccess.CanRead, ct)).Status;

        private async Task<(HttpStatusCode Status, Book? Book)> CheckAccessAsync(
            int bookId, string userId, bool isAdmin, Func<EbookFacts, bool> allowed, CancellationToken ct)
        {
            // #83, #87: no loan is needed; who may read or download is EbookAccess. A book the user
            // can't see is a 404, so its existence is never confirmed. Admins see every book, so for
            // them (and for readers who may read but not download) a refusal is a 403.
            var book = await _db.Books.AsNoTracking().FirstOrDefaultAsync(b => b.BookId == bookId, ct);
            if (book is null)
                return (HttpStatusCode.NotFound, null);
            var visible = await IsVisibleToAsync(bookId, userId, ct);
            if ((!visible && !isAdmin) || book.EpubFileKey is null)
                return (HttpStatusCode.NotFound, null);

            var facts = new EbookFacts(book.BookType, HasFile: true, IsMine: book.OwnerId == userId,
                IsSharedLibrary: book.OwnerId == null, VisibleToMe: visible, IsAdmin: isAdmin);
            if (!allowed(facts))
                return (HttpStatusCode.Forbidden, null);

            return (HttpStatusCode.OK, book);
        }

        private async Task<(HttpStatusCode Status, EpubDownload? Download)> OpenFileAsync(
            int bookId, string userId, bool isAdmin, Func<EbookFacts, bool> allowed, CancellationToken ct)
        {
            var (status, book) = await CheckAccessAsync(bookId, userId, isAdmin, allowed, ct);
            if (book is null)
                return (status, null);

            var stream = await _storage.OpenReadAsync(book.EpubFileKey!, ct); // CheckAccessAsync made sure it has one
            if (stream is null)
            {
                _logger.LogWarning("EPUB file {Key} for book {BookId} is missing from storage.", book.EpubFileKey, bookId);
                return (HttpStatusCode.NotFound, null);
            }

            return (HttpStatusCode.OK, new EpubDownload(stream, ToFileName(book.Title)));
        }

        public async Task<APIResponse<EbookStorageDto>> GetStorageAsync(string userId, CancellationToken ct = default)
        {
            var used = await _db.Books.Where(b => b.OwnerId == userId).SumAsync(b => b.EpubFileSize ?? 0, ct);
            return new APIResponse<EbookStorageDto>
            {
                IsSuccess = true,
                StatusCode = HttpStatusCode.OK,
                Result = new EbookStorageDto(used, _options.StorageLimitBytes),
            };
        }

        private const string NotYoursMessage = "Only the book's owner can change its EPUB file.";

        // #87: an owner changes their own book's file, admins the shared library's. Anyone else gets
        // 404 for a book they can't see, so its existence isn't confirmed, and 403 for one they can.
        private async Task<HttpStatusCode?> ChangeRefusedAsync(Book book, string userId, bool isAdmin, CancellationToken ct)
        {
            if (book.OwnerId == userId || (book.OwnerId == null && isAdmin))
                return null;
            return isAdmin || await IsVisibleToAsync(book.BookId, userId, ct)
                ? HttpStatusCode.Forbidden
                : HttpStatusCode.NotFound;
        }

        private Task<bool> IsVisibleToAsync(int bookId, string userId, CancellationToken ct) =>
            _db.Books.Where(b => b.BookId == bookId)
                .Where(BookVisibility.VisibleTo(userId, _db.Friendships))
                .AnyAsync(ct);

        private static async Task<bool> LooksLikeEpubAsync(UploadedFile file, CancellationToken ct)
        {
            // ZIP local file header is 30 bytes; the "mimetype" name and its content follow directly
            var header = new byte[30 + EpubSignature.Length];
            await using var stream = file.OpenReadStream();
            var read = await stream.ReadAtLeastAsync(header, header.Length, throwOnEndOfStream: false, ct);
            if (read < header.Length)
                return false;

            var isZip = header[0] == 0x50 && header[1] == 0x4B && header[2] == 0x03 && header[3] == 0x04; // "PK\3\4"
            return isZip && header.AsSpan(30).SequenceEqual(EpubSignature);
        }

        private static string ToFileName(string title)
        {
            var invalid = Path.GetInvalidFileNameChars();
            var cleaned = new string(title.Select(c => invalid.Contains(c) ? '_' : c).ToArray()).Trim();
            return (string.IsNullOrWhiteSpace(cleaned) ? "book" : cleaned) + ".epub";
        }

        // Fits the 255-character column, keeping the ".epub" ending
        private static string TrimFileName(string name)
        {
            const int max = 255;
            if (name.Length <= max) return name;
            var ext = Path.GetExtension(name);
            return name[..(max - ext.Length)] + ext;
        }

        private static APIResponse<T> Fail<T>(APIResponse<T> response, HttpStatusCode status, string message)
        {
            response.IsSuccess = false;
            response.StatusCode = status;
            response.ErrorMessages.Add(message);
            return response;
        }
    }
}