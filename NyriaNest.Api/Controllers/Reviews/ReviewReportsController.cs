using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using NyriaNest.Api.Auth;
using NyriaNest.Application.DTOs.Reviews;
using NyriaNest.Application.Reviews;
using NyriaNest.Domain.Constants;

namespace NyriaNest.Api.Controllers.Reviews
{
    // Reported reviews (#190). Readers report a review; admins see the reported ones and keep
    // them. Deleting one uses the admin delete in ReviewsController (DELETE api/Book/reviews/{id}).
    [Authorize]
    [ApiController]
    public class ReviewReportsController : ControllerBase
    {
        private readonly IReviewReportService _reports;

        public ReviewReportsController(IReviewReportService reports)
        {
            _reports = reports;
        }

        [HttpPost("api/reviews/{reviewId:int}/reports")]
        public async Task<IActionResult> Report(int reviewId, [FromBody] ReportReviewRequestDto request)
        {
            var response = await _reports.ReportAsync(User.GetUserId(), User.IsAdmin(), reviewId, request);
            return StatusCode((int)response.StatusCode, response);
        }

        [HttpGet("api/admin/reported-reviews")]
        [Authorize(Roles = Roles.SuperAdmin + "," + Roles.Admin)]
        public async Task<IActionResult> GetReported()
        {
            var response = await _reports.GetReportedAsync();
            return StatusCode((int)response.StatusCode, response);
        }

        [HttpPost("api/admin/reported-reviews/{reviewId:int}/keep")]
        [Authorize(Roles = Roles.SuperAdmin + "," + Roles.Admin)]
        public async Task<IActionResult> Keep(int reviewId)
        {
            var response = await _reports.KeepAsync(User.GetUserId(), reviewId);
            return StatusCode((int)response.StatusCode, response);
        }
    }
}
