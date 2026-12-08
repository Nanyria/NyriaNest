using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using NyriaNest.Api.Auth;
using NyriaNest.Application.Books;

namespace NyriaNest.Api.Controllers.Books;

[Route("api/[controller]")]
[ApiController]
public class LibraryController : ControllerBase
{
    private readonly IBookService _bookService;
    private readonly ICoverImageService _covers;
    public LibraryController(IBookService bookService, ICoverImageService covers)
    {
        _bookService = bookService;
        _covers = covers;
    }

    [HttpGet]
    public async Task<IActionResult> GetAllBooks()
    {
        var response = await _bookService.GetLibraryAsync(User.FindUserId(), User.IsAdmin()); // null when not logged in
        return StatusCode((int)response.StatusCode, response);
    }

    // #37: a book's uploaded cover. Public, because an img tag can't send the login token,
    // and a cover shows nothing private. The book decides which file is served; the URL's
    // ?v= changes with every upload, so the browser may cache each version for good.
    [AllowAnonymous]
    [HttpGet("{bookId:int}/cover")]
    public async Task<IActionResult> GetCover(int bookId, CancellationToken ct)
    {
        var cover = await _covers.OpenAsync(bookId, ct);
        if (cover is null)
            return NotFound();

        Response.Headers.CacheControl = "public, max-age=31536000, immutable";
        // Never let the browser guess another type than the one we checked
        Response.Headers.XContentTypeOptions = "nosniff";
        return File(cover.Content, cover.ContentType);
    }

    // No reservations endpoint here: readers see their own place in the queue in the
    // list above (MyQueuePosition), and the whole queue is admin-only (#71)


}
