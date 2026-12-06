using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using NyriaNest.Api.Auth;
using NyriaNest.Application.DTOs.Reviews;
using NyriaNest.Application.Reviews;
using NyriaNest.Domain.Constants;

namespace NyriaNest.Api.Controllers.Reviews
{
    // Reviews and ratings: a book's reviews, open to everyone, and the logged-in user's own,
    // taken from the token – never from the URL or the body. Admins removing other users'
    // reviews have their own admin routes at the end (#50). Each action carries its full route, so the URLs stayed
    // the same when the two controllers became one (#158).
    [Authorize]
    [ApiController]
    public class ReviewsController : ControllerBase
    {
        private readonly IReviewService _reviews;

        public ReviewsController(IReviewService reviews)
        {
            _reviews = reviews;
        }

        // A book's reviews, beside the library list in api/Library. A logged-in reader's own
        // review is marked, so the token is read when there is one.
        [HttpGet("api/Library/review/{bookId:int}")]
        [AllowAnonymous]
        public async Task<IActionResult> GetBookReview(int bookId)
        {
            var response = await _reviews.GetBookReviewsAsync(bookId, User.FindUserId());
            return StatusCode((int)response.StatusCode, response);
        }

        [HttpGet("api/UserActions/reviews")]
        public async Task<IActionResult> GetUserReviews()
        {
            var response = await _reviews.GetUserReviewsAsync(User.GetUserId());
            return StatusCode((int)response.StatusCode, response);
        }

        [HttpPost("api/UserActions/newReview")]
        public async Task<IActionResult> CreateReview([FromBody] CreateReviewItemDto createReviewDto)
        {
            // Whatever userId the body says, the review is written by the logged-in user
            createReviewDto.UserId = User.GetUserId();
            var response = await _reviews.CreateReviewAsync(createReviewDto);
            return StatusCode((int)response.StatusCode, response);
        }

        [HttpPut("api/UserActions/editReview/{reviewId}")]
        public async Task<IActionResult> EditReview([FromRoute] int reviewId, [FromBody] ReviewItemDto updateReviewDto)
        {
            var response = await _reviews.EditReviewAsync(User.GetUserId(), reviewId, updateReviewDto);
            return StatusCode((int)response.StatusCode, response);
        }

        [HttpDelete("api/UserActions/deleteReview/{reviewId}")]
        public async Task<IActionResult> DeleteReview([FromRoute] int reviewId)
        {
            var response = await _reviews.RemoveReviewItemAsync(User.GetUserId(), reviewId);
            return StatusCode((int)response.StatusCode, response);
        }

        [HttpPut("api/UserActions/editRating/{reviewId}")]
        public async Task<IActionResult> EditRating([FromRoute] int reviewId, [FromBody] RatingItemDto ratingDto)
        {
            var response = await _reviews.EditRatingAsync(User.GetUserId(), reviewId, ratingDto);
            return StatusCode((int)response.StatusCode, response);
        }

        [HttpDelete("api/UserActions/deleteRating/{reviewId}")]
        public async Task<IActionResult> DeleteRating([FromRoute] int reviewId)
        {
            var response = await _reviews.RemoveRatingAsync(User.GetUserId(), reviewId);
            return StatusCode((int)response.StatusCode, response);
        }

        // Moderation (#50): an admin removes anyone's review, or only its rating, with a reason the
        // author is told. Beside the other admin book endpoints in api/Book.
        [HttpDelete("api/Book/reviews/{reviewId:int}")]
        [Authorize(Roles = Roles.SuperAdmin + "," + Roles.Admin)]
        public async Task<IActionResult> RemoveReviewAsAdmin([FromRoute] int reviewId, [FromBody] AdminRemoveReviewDto body)
        {
            var response = await _reviews.RemoveReviewAsAdminAsync(reviewId, body.Reason);
            return StatusCode((int)response.StatusCode, response);
        }

        [HttpDelete("api/Book/reviews/{reviewId:int}/rating")]
        [Authorize(Roles = Roles.SuperAdmin + "," + Roles.Admin)]
        public async Task<IActionResult> RemoveRatingAsAdmin([FromRoute] int reviewId, [FromBody] AdminRemoveReviewDto body)
        {
            var response = await _reviews.RemoveRatingAsAdminAsync(reviewId, body.Reason);
            return StatusCode((int)response.StatusCode, response);
        }
    }
}
