using Microsoft.EntityFrameworkCore;
using NyriaNest.Application.Common;
using NyriaNest.Application.Interfaces;
using System.Net;

namespace NyriaNest.Application.Books
{
    public record CoverImageFile(Stream Content, string ContentType);

    public interface ICoverImageService
    {
        /// <summary>
        /// Uploads a book's cover. With <paramref name="ownerId"/> only that owner's book can be
        /// changed (anything else looks missing); without it, any book (admins).
        /// </summary>
        Task<APIResponse<string>> UploadAsync(int bookId, string? ownerId, UploadedFile? file, CancellationToken ct = default);
        /// <summary>The book's uploaded cover, or null when it has none (a pasted URL or no cover).</summary>
        Task<CoverImageFile?> OpenAsync(int bookId, CancellationToken ct = default);
    }

    /// <summary>
    /// Book covers uploaded as files (#37). The page shrinks an image before uploading,
    /// so the checks here only stop uploads that skip the page. The file is stored under
    /// "covers/{bookId}/{random}.{ext}", a key kept on the book (CoverImageKey) and never
    /// sent to the browser. The cover URL goes by book, "api/Library/{bookId}/cover?v={random}",
    /// with a new version on every upload. A cover is that or a pasted URL, never both.
    /// </summary>
    public class CoverImageService : ICoverImageService
    {
        public const long MaxFileSize = 2 * 1024 * 1024; // 2 MB
        private const string KeyPrefix = "covers/";

        private readonly IFileStorage _storage;
        private readonly IAppDbContext _dbContext;

        public CoverImageService(IFileStorage storage, IAppDbContext dbContext)
        {
            _storage = storage;
            _dbContext = dbContext;
        }

        public async Task<APIResponse<string>> UploadAsync(int bookId, string? ownerId, UploadedFile? file, CancellationToken ct = default)
        {
            var response = new APIResponse<string> { IsSuccess = false, StatusCode = HttpStatusCode.BadRequest };

            var book = await _dbContext.Books.SingleOrDefaultAsync(b => b.BookId == bookId, ct);
            if (book is null || (ownerId is not null && book.OwnerId != ownerId))
            {
                response.StatusCode = HttpStatusCode.NotFound;
                return Fail(response, "Book not found.");
            }

            if (file is null || file.Length == 0)
                return Fail(response, "No image was uploaded.");
            if (file.Length > MaxFileSize)
                return Fail(response, "Image must be under 2 MB.");

            var type = await ImageTypes.DetectAsync(file, ct);
            if (type is null)
                return Fail(response, "Supported formats are JPEG, PNG and WebP.");

            var key = $"{KeyPrefix}{bookId}/{Guid.NewGuid():N}.{type.Value.Extension}";
            await using (var stream = file.OpenReadStream())
            {
                await _storage.SaveAsync(stream, key, ct);
            }

            // The upload replaces whatever the cover was, a pasted URL or an earlier upload.
            // A new version of its own, so the URL doesn't give the file's name away.
            var oldKey = book.CoverImageKey;
            book.CoverImageKey = key;
            book.CoverImagePath = $"api/Library/{bookId}/cover?v={Guid.NewGuid():N}";
            try
            {
                await _dbContext.SaveChangesAsync(ct);
            }
            catch
            {
                // Don't leave an orphaned file behind if the book couldn't be saved
                await _storage.DeleteAsync(key, CancellationToken.None);
                throw;
            }

            if (oldKey is not null)
                await _storage.DeleteAsync(oldKey, ct);

            response.IsSuccess = true;
            response.StatusCode = HttpStatusCode.OK;
            response.Result = book.CoverImagePath;
            return response;
        }

        public async Task<CoverImageFile?> OpenAsync(int bookId, CancellationToken ct = default)
        {
            var key = await _dbContext.Books
                .Where(b => b.BookId == bookId)
                .Select(b => b.CoverImageKey)
                .SingleOrDefaultAsync(ct);
            if (key is null)
                return null;

            var contentType = ImageTypes.ContentTypeFor(Path.GetExtension(key).TrimStart('.'));
            if (contentType is null)
                return null;

            var stream = await _storage.OpenReadAsync(key, ct);
            return stream is null ? null : new CoverImageFile(stream, contentType);
        }

        private static APIResponse<string> Fail(APIResponse<string> response, string message)
        {
            response.ErrorMessages.Add(message);
            return response;
        }
    }
}
