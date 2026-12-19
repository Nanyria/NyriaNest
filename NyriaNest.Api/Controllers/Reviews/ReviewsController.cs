using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using NyriaNest.Api.Auth;
using NyriaNest.Application.DTOs.Reviews;
using NyriaNest.Application.Reviews;
using NyriaNest.Domain.Constants;

namespace NyriaNest.Api.Controllers.Reviews
{
    // Reviews and ratings (#187: REST URLs; a review is of the book's work). A book's reviews
    // are open to everyone; writing, changing and deleting is the logged-in user's own, taken
    // from the token – never from the URL or the body. Admins removing other users' reviews
    // have their own admin route at the end (#50). Each action carries its full route.
    [Authorize]
    [ApiController]
    public class ReviewsController : ControllerBase
    {
        private readonly IReviewService _reviews;

        public ReviewsController(IReviewService reviews)
        {
            _reviews = reviews;
        }

        // Everyone's reviews of the book's work. The token is read when there is one, as a book
        // you can't see looks missing.
        [HttpGet("api/books/{bookId:int}/reviews")]
        [AllowAnonymous]
        public async Task<IActionResult> GetBookReviews(int bookId)
        {
            var response = await _reviews.GetBookReviewsAsync(bookId, User.FindUserId());
            return StatusCode((int)response.StatusCode, response);
        }

        // A user's reviews, for their user page and my own list (#188; replaces
        // api/UserActions/reviews). take = only the latest few.
        [HttpGet("api/users/{userName}/reviews")]
        public async Task<IActionResult> GetUserReviews([FromRoute] string userName, [FromQuery] int? take)
        {
            var response = await _reviews.GetUserReviewsAsync(userName, User.GetUserId(), take);
            return StatusCode((int)response.StatusCode, response);
        }

        // Discover > Reviews (#194): other people's reviews of books I can get, paged. The filters
        // and sort come from the page's URL: q, rating, genre, from, includeRatingsOnly,
        // includeRead, sort (rating, newest, reviews), page, pageSize.
        [HttpGet("api/reviews")]
        public async Task<IActionResult> GetFeed([FromQuery] ReviewFeedQuery query)
        {
            var response = await _reviews.GetFeedAsync(User.GetUserId(), query);
            return StatusCode((int)response.StatusCode, response);
        }

        [HttpPost("api/books/{bookId:int}/reviews")]
        public async Task<IActionResult> CreateReview(int bookId, [FromBody] ReviewRequestDto request)
        {
            var response = await _reviews.CreateReviewAsync(User.GetUserId(), bookId, request);
            return StatusCode((int)response.StatusCode, response);
        }

        [HttpPut("api/reviews/{reviewId:int}")]
        public async Task<IActionResult> EditReview(int reviewId, [FromBody] ReviewRequestDto request)
        {
            var response = await _reviews.EditReviewAsync(User.GetUserId(), reviewId, request);
            return StatusCode((int)response.StatusCode, response);
        }

        [HttpDelete("api/reviews/{reviewId:int}")]
        public async Task<IActionResult> DeleteReview(int reviewId)
        {
            var response = await _reviews.RemoveReviewItemAsync(User.GetUserId(), reviewId);
            return StatusCode((int)response.StatusCode, response);
        }

        [HttpDelete("api/Book/reviews/{reviewId:int}")]
        [Authorize(Roles = Roles.SuperAdmin + "," + Roles.Admin)]
        public async Task<IActionResult> RemoveReviewAsAdmin([FromRoute] int reviewId, [FromBody] AdminRemoveReviewDto body)
        {
            var response = await _reviews.RemoveReviewAsAdminAsync(reviewId, body.Reason);
            return StatusCode((int)response.StatusCode, response);
        }

    }
}
