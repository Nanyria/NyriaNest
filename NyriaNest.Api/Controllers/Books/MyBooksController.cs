using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.ModelBinding;
using NyriaNest.Api.Auth;
using NyriaNest.Application.Books;
using NyriaNest.Application.DTOs.Books;
using NyriaNest.Application.Loans;

namespace NyriaNest.Api.Controllers.Books;

// The logged-in user's own books (#83), the owner taken from the token. Someone else's
// book or a shared-library book looks missing (404); admins change those through api/Book.
[Authorize]
[ApiController]
[Route("api/my/books")]
public class MyBooksController : ControllerBase
{
    private readonly IBookService _bookService;
    private readonly ILoanService _loanService;
    private readonly ICoverImageService _covers;
    private readonly IEpubService _epubs;

    public MyBooksController(IBookService bookService, ILoanService loanService, ICoverImageService covers, IEpubService epubs)
    {
        _bookService = bookService;
        _loanService = loanService;
        _covers = covers;
        _epubs = epubs;
    }

    [HttpGet]
    public async Task<IActionResult> GetMyBooks()
    {
        var response = await _bookService.GetOwnBooksAsync(User.GetUserId());
        return StatusCode((int)response.StatusCode, response);
    }

    // #87: how much of my e-book storage my EPUB files use, e.g. "34 of 200 MB"
    [HttpGet("storage")]
    public async Task<IActionResult> GetMyStorage(CancellationToken ct)
    {
        var response = await _epubs.GetStorageAsync(User.GetUserId(), ct);
        return StatusCode((int)response.StatusCode, response);
    }

    [HttpGet("{bookId:int}")]
    public async Task<IActionResult> GetMyBook(int bookId)
    {
        var response = await _bookService.GetOwnBookAsync(bookId, User.GetUserId());
        return StatusCode((int)response.StatusCode, response);
    }

    [HttpPost]
    public async Task<IActionResult> AddMyBook([FromBody] SlimBookDto book)
    {
        var response = await _bookService.AddOwnBookAsync(book, User.GetUserId());
        return StatusCode((int)response.StatusCode, response);
    }

    [HttpPut("{bookId:int}")]
    public async Task<IActionResult> UpdateMyBook(int bookId, [FromBody] SlimBookDto book)
    {
        var response = await _bookService.UpdateOwnBookAsync(bookId, User.GetUserId(), book);
        return StatusCode((int)response.StatusCode, response);
    }

    // #37: upload my book's cover (JPEG, PNG or WebP). Returns its URL, which is now the cover.
    // The request limit leaves room above the service's 2 MB, so a slightly too large
    // file gets the service's clear message instead of a bare 413.
    [HttpPut("{bookId:int}/cover")]
    [RequestSizeLimit(CoverImageService.MaxFileSize + 1024 * 1024)]
    [RequestFormLimits(MultipartBodyLengthLimit = CoverImageService.MaxFileSize + 1024 * 1024)]
    public async Task<IActionResult> UploadMyBookCover(int bookId, IFormFile? file, CancellationToken ct)
    {
        var response = await _covers.UploadAsync(bookId, User.GetUserId(), file?.ToUploadedFile(), ct);
        return StatusCode((int)response.StatusCode, response);
    }

    // A book lent to a name gets 409 with a question; the client asks and sends { confirmLent: true }
    [HttpDelete("{bookId:int}")]
    public async Task<IActionResult> DeleteMyBook(int bookId,
        [FromBody(EmptyBodyBehavior = EmptyBodyBehavior.Allow)] DeleteMyBookRequest? body)
    {
        var response = await _bookService.DeleteOwnBookAsync(bookId, User.GetUserId(), body?.ConfirmLent ?? false);
        return StatusCode((int)response.StatusCode, response);
    }

    // The whole history, admins' changes included
    [HttpGet("{bookId:int}/history")]
    public async Task<IActionResult> GetMyBookHistory(int bookId)
    {
        var response = await _bookService.GetOwnBookHistoryAsync(bookId, User.GetUserId());
        return StatusCode((int)response.StatusCode, response);
    }

    // Lent to a name: friends borrow by asking for the book (#85), so a user id is refused
    [HttpPost("{bookId:int}/lend")]
    public async Task<IActionResult> LendMyBook(int bookId, [FromBody] LendBookRequest body)
    {
        var response = await _loanService.LendOwnBookAsync(bookId, User.GetUserId(), body);
        return StatusCode((int)response.StatusCode, response);
    }

    // The body is optional: without a date it was returned today
    [HttpPost("{bookId:int}/return")]
    public async Task<IActionResult> ReturnMyBook(int bookId,
        [FromBody(EmptyBodyBehavior = EmptyBodyBehavior.Allow)] ReturnBookRequest? body)
    {
        var response = await _loanService.ReturnOwnBookAsync(bookId, User.GetUserId(), body ?? new ReturnBookRequest(null));
        return StatusCode((int)response.StatusCode, response);
    }

    // #133: a new due date for the ongoing loan; a friend who has the book is told
    [HttpPut("{bookId:int}/due-date")]
    public async Task<IActionResult> ChangeDueDate(int bookId, [FromBody] ChangeDueDateRequest body)
    {
        var response = await _loanService.ChangeOwnDueDateAsync(bookId, User.GetUserId(), body);
        return StatusCode((int)response.StatusCode, response);
    }

    // #149: the friend's request to extend the loan. The body is optional: without a date, the one they asked for.
    [HttpPut("{bookId:int}/extension/approve")]
    public async Task<IActionResult> ApproveExtension(int bookId,
        [FromBody(EmptyBodyBehavior = EmptyBodyBehavior.Allow)] ApproveExtensionRequest? body)
    {
        var response = await _loanService.ApproveOwnExtensionAsync(bookId, User.GetUserId(), body ?? new ApproveExtensionRequest(null));
        return StatusCode((int)response.StatusCode, response);
    }

    [HttpPut("{bookId:int}/extension/decline")]
    public async Task<IActionResult> DeclineExtension(int bookId)
    {
        var response = await _loanService.DeclineOwnExtensionAsync(bookId, User.GetUserId());
        return StatusCode((int)response.StatusCode, response);
    }

    // #134: the body is optional, so marking a book lost is one click
    [HttpPost("{bookId:int}/lost")]
    public async Task<IActionResult> MarkMyBookLost(int bookId,
        [FromBody(EmptyBodyBehavior = EmptyBodyBehavior.Allow)] MarkLostRequest? body)
    {
        var response = await _bookService.MarkOwnBookLostAsync(bookId, User.GetUserId(), body?.Notes,
            body?.LostByFriend ?? false, body?.ReturnedFirst ?? false);
        return StatusCode((int)response.StatusCode, response);
    }

    // #134: found again, whoever marked it lost; no body
    [HttpPost("{bookId:int}/found")]
    public async Task<IActionResult> MarkMyBookFound(int bookId)
    {
        var response = await _bookService.MarkOwnBookFoundAsync(bookId, User.GetUserId());
        return StatusCode((int)response.StatusCode, response);
    }

    public record DeleteMyBookRequest(bool ConfirmLent);
    // LostByFriend: whoever had it lost it. ReturnedFirst: it came back, then got lost. Not both.
    public record MarkLostRequest(string? Notes, bool LostByFriend = false, bool ReturnedFirst = false);
}
