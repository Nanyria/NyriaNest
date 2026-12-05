using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.ModelBinding;
using NyriaNest.Api.Auth;
using NyriaNest.Application.DTOs.Books;
using NyriaNest.Application.Loans;

namespace NyriaNest.Api.Controllers.Loans
{
    // The logged-in user's own loans, taken from the token – never from the URL or the body.
    // Friends borrow by asking (api/borrow-requests, #85); the owner lends and confirms returns
    // through api/my/books. The old self-service borrow and return went with the shared library's
    // physical books (ADR 0004).
    [Authorize]
    [ApiController]
    [Route("api/UserActions")]
    public class LoansController : ControllerBase
    {
        private readonly ILoanService _loans;

        public LoansController(ILoanService loans)
        {
            _loans = loans;
        }

        [HttpGet("checkedout")]
        public async Task<IActionResult> GetCheckedOutBooks()
        {
            var response = await _loans.GetCheckedOutBooksAsync(User.GetUserId());
            return StatusCode((int)response.StatusCode, response);
        }

        // #85 10e: the books I borrowed from friends and gave back, newest return first
        [HttpGet("loan-history")]
        public async Task<IActionResult> GetLoanHistory()
        {
            var response = await _loans.GetLoanHistoryAsync(User.GetUserId());
            return StatusCode((int)response.StatusCode, response);
        }

        // #85: a friend's book. I say I returned it, and when; the owner confirms through
        // api/my/books/{id}/return. A book that isn't lent to me looks missing (404).
        // The body is optional: without a date it was returned today.
        [HttpPut("report-returned/{bookId}")]
        public async Task<IActionResult> ReportReturned([FromRoute] int bookId,
            [FromBody(EmptyBodyBehavior = EmptyBodyBehavior.Allow)] ReturnBookRequest? body)
        {
            var response = await _loans.ReportReturnedAsync(bookId, User.GetUserId(), body ?? new ReturnBookRequest(null));
            return StatusCode((int)response.StatusCode, response);
        }

        // #149: a friend's book. I ask to extend the loan until a date after the due date; asking
        // again replaces it. The owner answers through api/my/books/{id}/extension/approve|decline.
        [HttpPut("request-extension/{bookId}")]
        public async Task<IActionResult> RequestExtension([FromRoute] int bookId, [FromBody] RequestExtensionRequest body)
        {
            var response = await _loans.RequestExtensionAsync(bookId, User.GetUserId(), body);
            return StatusCode((int)response.StatusCode, response);
        }
    }
}
