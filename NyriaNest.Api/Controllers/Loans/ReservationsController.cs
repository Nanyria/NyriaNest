using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using NyriaNest.Api.Auth;
using NyriaNest.Application.Loans;
using NyriaNest.Domain.Constants;

namespace NyriaNest.Api.Controllers.Loans
{
    // Reservations: the logged-in user's own, taken from the token – never from the URL or the
    // body – and a book's whole queue for admins. Each action carries its full route, so the
    // URLs stayed the same when the two controllers became one (#158).
    [Authorize]
    [ApiController]
    public class ReservationsController : ControllerBase
    {
        private readonly IReservationService _reservations;

        public ReservationsController(IReservationService reservations)
        {
            _reservations = reservations;
        }

        [HttpGet("api/UserActions/reserved")]
        public async Task<IActionResult> GetReservedBooks()
        {
            var response = await _reservations.GetReservedBooksAsync(User.GetUserId());
            return StatusCode((int)response.StatusCode, response);
        }

        [HttpPut("api/UserActions/reserve/{bookId}")]
        public async Task<IActionResult> ReserveBook([FromRoute] int bookId)
        {
            var response = await _reservations.ReserveBookAsync(User.GetUserId(), bookId);
            return StatusCode((int)response.StatusCode, response);
        }

        [HttpPut("api/UserActions/unreserve/{bookId}")]
        public async Task<IActionResult> UnreserveBook([FromRoute] int bookId)
        {
            var response = await _reservations.CancelReservationAsync(User.GetUserId(), bookId);
            return StatusCode((int)response.StatusCode, response);
        }

        /// <summary>The whole reservation queue, oldest first, with each reader's name (admins only, #71).</summary>
        [HttpGet("api/Book/{bookId:int}/reservations")]
        [Authorize(Roles = Roles.SuperAdmin + "," + Roles.Admin)]
        public async Task<IActionResult> GetBookReservations(int bookId)
        {
            var response = await _reservations.GetBookReservationsAsync(bookId);
            return StatusCode((int)response.StatusCode, response);
        }
    }
}
