using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using NyriaNest.Api.Auth;
using NyriaNest.Application.DTOs.Users;
using NyriaNest.Application.Friends;
using NyriaNest.Application.Reviews;
using NyriaNest.Application.Users;
using NyriaNest.Domain.Constants;

namespace NyriaNest.Api.Controllers.Users
{
    [Authorize(Roles = Roles.SuperAdmin + "," + Roles.Admin)]
    [ApiController]
    // A fixed route: the class name no longer matches it
    [Route("api/User")]
    public class UsersController : ControllerBase
    {
        private readonly IUserAdminService _users;
        private readonly IReviewService _reviews;
        private readonly IFriendshipService _friends;

        public UsersController(IUserAdminService users, IReviewService reviews, IFriendshipService friends)
        {
            _users = users;
            _reviews = reviews;
            _friends = friends;
        }

        // The admin making the request, from the token. What they may do to whom is
        // decided in UserAdminService (AdminMayNotUpdate / AdminMayNotDelete).
        private bool IsSuperAdmin => User.IsInRole(Roles.SuperAdmin);
        [HttpGet]
        public async Task<IActionResult> GetAllUsers()
        {
            var response = await _users.GetAllUsersAsync();
            return StatusCode((int)response.StatusCode, response);
        }
        [Authorize(Roles = Roles.SuperAdmin)]
        [HttpPost("create-admin")]
        public async Task<IActionResult> CreateAdminUser([FromBody] CreateAdminUserDto adminUserDto)
        {
            if (!ModelState.IsValid)
                return BadRequest(ModelState);

            var response = await _users.CreateAdminUserAsync(adminUserDto);
            return StatusCode((int)response.StatusCode, response);
        }
        [HttpDelete("{userId}")]
        public async Task<IActionResult> DeleteUser([FromRoute] string userId)
        {
            var response = await _users.DeleteUserAsync(IsSuperAdmin, userId);
            return StatusCode((int)response.StatusCode, response);
        }
        [HttpPut("updateAsAdmin/{userId}")]
        public async Task<IActionResult> UpdateUserAsAdmin([FromRoute] string userId, [FromBody] UpdateUserAsAdminDto updateUserDto)
        {
            var response = await _users.UpdateUserAsAdminAsync(User.GetUserId(), IsSuperAdmin, userId, updateUserDto);
            return StatusCode((int)response.StatusCode, response);
        }

        [HttpGet("{userId}")]
        public async Task<IActionResult> GetUserById([FromRoute] string userId)
        {
            var response = await _users.GetUserForAdminAsync(userId);
            return StatusCode((int)response.StatusCode, response);
        }


        // #50: the user's reviews and ratings, for the user details page (#63)
        [HttpGet("{userId}/reviews")]
        public async Task<IActionResult> GetUserReviews([FromRoute] string userId)
        {
            var response = await _reviews.GetUserReviewsAsAdminAsync(userId);
            return StatusCode((int)response.StatusCode, response);
        }

        // #168: the user's friends and pending requests, read-only, for the user details page
        [HttpGet("{userId}/friends")]
        public async Task<IActionResult> GetUserFriends([FromRoute] string userId)
        {
            var response = await _friends.GetOverviewAsAdminAsync(userId);
            return StatusCode((int)response.StatusCode, response);
        }

        // #50: what the user did and the borrow requests they sent, newest first.
        // type: loans, reservations or requests; left out, everything.
        [HttpGet("history/{userId}")]
        public async Task<IActionResult> GetUserHistory([FromRoute] string userId,
            [FromQuery] string? type = null, [FromQuery] int page = 1, [FromQuery] int pageSize = 20)
        {
            var response = await _users.GetUserHistoryAsync(userId, type, page, pageSize);
            return StatusCode((int)response.StatusCode, response);
        }
    }
}
