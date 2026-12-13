using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using NyriaNest.Api.Auth;
using NyriaNest.Application.Common;
using NyriaNest.Application.DTOs.Reading;
using NyriaNest.Application.Reading;
using System.Net;

namespace NyriaNest.Api.Controllers.Reading
{
    /// <summary>
    /// The logged-in reader's progress with a book (#137, #179), taken from the token: their state
    /// for any book they can see, and their place in an e-book they may read.
    /// </summary>
    [Authorize]
    [ApiController]
    [Route("api/Book/{bookId:int}")]
    public class ReadingProgressController : ControllerBase
    {
        private readonly IReadingProgressService _progress;

        public ReadingProgressController(IReadingProgressService progress)
        {
            _progress = progress;
        }

        /// <summary>Set my state: Not started (0), Reading (1) or Read (2). Not started is how it's cleared.</summary>
        [HttpPut("reading-state")]
        public async Task<IActionResult> SetState(int bookId, SetReadingStateRequest request, CancellationToken ct) =>
            ToResult(await _progress.SetStateAsync(bookId, User.GetUserId(), request.State, ct));

        /// <summary>My place in the e-book, or 204 when none is saved.</summary>
        [HttpGet("progress")]
        public async Task<IActionResult> GetPlace(int bookId, CancellationToken ct) =>
            ToResult(await _progress.GetPlaceAsync(bookId, User.GetUserId(), User.IsAdmin(), ct));

        /// <summary>Save my place in the e-book; a second save updates it.</summary>
        [HttpPut("progress")]
        public async Task<IActionResult> SavePlace(int bookId, SaveReadingPlaceRequest request, CancellationToken ct) =>
            ToResult(await _progress.SavePlaceAsync(bookId, User.GetUserId(), User.IsAdmin(), request, ct));

        // 204 has no body
        private IActionResult ToResult<T>(APIResponse<T> response) =>
            response.StatusCode == HttpStatusCode.NoContent ? NoContent() : StatusCode((int)response.StatusCode, response);
    }
}
