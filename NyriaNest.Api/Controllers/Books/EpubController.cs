using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using NyriaNest.Api.Auth;
using NyriaNest.Application.Books;

namespace NyriaNest.Api.Controllers.Books
{
    [Route("api/Book/{bookId:int}/epub")]
    [ApiController]
    public class EpubController : ControllerBase
    {
        private readonly IEpubService _epubService;

        public EpubController(IEpubService epubService)
        {
            _epubService = epubService;
        }

        /// <summary>
        /// Upload or replace the EPUB file for a book: the owner for their own e-book, admins for the
        /// shared library (#87). Within Ebooks:MaxFileSizeMb, and an owner's files within Ebooks:StorageLimitMb.
        /// </summary>
        [HttpPost]
        [Authorize]
        [RequestSizeLimit(EpubService.UploadCeiling + 1024 * 1024)] // file + room for the form
        [RequestFormLimits(MultipartBodyLengthLimit = EpubService.UploadCeiling + 1024 * 1024)]
        public async Task<IActionResult> Upload(int bookId, IFormFile file, CancellationToken ct)
        {
            var response = await _epubService.UploadAsync(bookId, file.ToUploadedFile(), User.GetUserId(), User.IsAdmin(), ct);
            return StatusCode((int)response.StatusCode, response);
        }

        /// <summary>
        /// Download the EPUB (#87, ADR 0003): its owner, and admins for the shared library; everyone
        /// else reads it in the app (#27). 404 for a book you can't see, 403 for one you can read
        /// but not download.
        /// </summary>
        [HttpGet]
        [Authorize]
        public async Task<IActionResult> Download(int bookId, CancellationToken ct)
        {
            var (status, download) = await _epubService.GetForUserAsync(bookId, User.GetUserId(), User.IsAdmin(), ct);

            if (download is null)
                return StatusCode((int)status);

            return File(download.Content, "application/epub+zip", download.FileName);
        }

        /// <summary>
        /// The EPUB for the in-app reader (#27): anyone who can read it. Inline with no file name and
        /// not cached, so the app doesn't offer it as a download; this isn't copy protection.
        /// 404 for a book you can't see or without a file, 403 for an admin on a member's e-book.
        /// </summary>
        [HttpGet("read")]
        [Authorize]
        public async Task<IActionResult> Read(int bookId, CancellationToken ct)
        {
            var (status, file) = await _epubService.GetForReadingAsync(bookId, User.GetUserId(), User.IsAdmin(), ct);

            if (file is null)
                return StatusCode((int)status);

            Response.Headers.CacheControl = "no-store";
            return File(file.Content, "application/epub+zip");
        }

        /// <summary>Remove the EPUB file from a book: the owner for their own e-book, admins for the shared library.</summary>
        [HttpDelete]
        [Authorize]
        public async Task<IActionResult> Delete(int bookId, CancellationToken ct)
        {
            var response = await _epubService.DeleteAsync(bookId, User.GetUserId(), User.IsAdmin(), ct);
            return StatusCode((int)response.StatusCode, response);
        }
    }
}