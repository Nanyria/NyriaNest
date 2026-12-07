using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using NyriaNest.Api.Auth;
using NyriaNest.Application.Friends;

namespace NyriaNest.Api.Controllers.Users
{
    // #144: a member's page at /users/:userName. Any logged-in member; the service decides what the
    // caller gets, so a non-friend's response never contains the name. Unknown or deleted user: 404.
    [Authorize]
    [ApiController]
    [Route("api/users")]
    public class UserPageController : ControllerBase
    {
        private readonly IFriendshipService _friends;

        public UserPageController(IFriendshipService friends)
        {
            _friends = friends;
        }

        [HttpGet("{userName}")]
        public async Task<IActionResult> GetUserPage([FromRoute] string userName)
        {
            var response = await _friends.GetUserPageAsync(User.GetUserId(), userName);
            return StatusCode((int)response.StatusCode, response);
        }
    }
}
