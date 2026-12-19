using System.ComponentModel.DataAnnotations;
using NyriaNest.Domain.Enums;

namespace NyriaNest.Application.DTOs.Friends
{
    /// <summary>
    /// A friendship or request seen from one user's side (#84): "friend" is the other person,
    /// and "I share" / "friend shares" are already turned the right way round.
    /// </summary>
    public class FriendshipDto
    {
        public int Id { get; set; }
        public string FriendUserId { get; set; } = "";
        public string FriendUserName { get; set; } = "";

        /// <summary>The friend's profile picture; null when they have none (the app shows the default one).</summary>
        public string? FriendProfilePictureUrl { get; set; }

        public FriendshipStatus Status { get; set; }

        /// <summary>True when I sent the request, false when the friend did.</summary>
        public bool SentByMe { get; set; }

        public DateTime RequestedAt { get; set; }

        /// <summary>"Friends since"; null until accepted.</summary>
        public DateTime? AcceptedAt { get; set; }

        public bool ISharePhysicalLibrary { get; set; }
        public bool IShareEbooks { get; set; }
        public bool FriendSharesPhysicalLibrary { get; set; }
        public bool FriendSharesEbooks { get; set; }
    }

    /// <summary>Everything the Friends page shows (#84), including "7 of 10" for each limit.</summary>
    public class FriendsOverviewDto
    {
        public List<FriendshipDto> Friends { get; set; } = [];

        /// <summary>Requests I sent that are waiting for an answer.</summary>
        public List<FriendshipDto> Sent { get; set; } = [];

        /// <summary>Requests sent to me that I haven't answered.</summary>
        public List<FriendshipDto> Received { get; set; } = [];

        public int PhysicalLibraryUsed { get; set; }
        public int PhysicalLibraryLimit { get; set; }
        public int EbooksUsed { get; set; }
        public int EbooksLimit { get; set; }
    }

    /// <summary>The body of "send a friend request": who to ask, by user name.</summary>
    public class SendFriendRequestDto
    {
        [Required]
        public string UserName { get; set; } = "";
    }

    /// <summary>The body of "turn a sharing setting on or off".</summary>
    public class SetSharingDto
    {
        public bool On { get; set; }
    }

    /// <summary>Someone found by user name, to send a request to. Only the user name, nothing personal.</summary>
    public class UserSearchResultDto
    {
        public string UserId { get; set; } = "";
        public string UserName { get; set; } = "";
    }

    /// <summary>
    /// #144: another member's page, seen from my side. Everyone logged in gets the user name, picture,
    /// bio and the friendship status; only friends get <see cref="Friend"/>. Never the email.
    /// </summary>
    public class UserPageDto
    {
        public string UserName { get; set; } = "";

        /// <summary>Null when they have none (the app shows the default one).</summary>
        public string? ProfilePictureUrl { get; set; }

        public string? Bio { get; set; }

        /// <summary>My own page: shows what other members see, so no name.</summary>
        public bool IsMe { get; set; }

        /// <summary>#176: their own books that aren't e-books or audiobooks, still there (not Lost or Removed). Shown to everyone.</summary>
        public int PhysicalBookCount { get; set; }

        /// <summary>#176: their own e-books and audiobooks, still there; not the shared library's. Shown to everyone.</summary>
        public int EbookCount { get; set; }

        /// <summary>The request or friendship to act on; null when there's none (or it was declined).</summary>
        public int? FriendshipId { get; set; }

        /// <summary>Pending or Accepted; null when there's no friendship, also after a decline.</summary>
        public FriendshipStatus? Status { get; set; }

        /// <summary>True when I sent the pending request.</summary>
        public bool SentByMe { get; set; }

        /// <summary>Only for friends; null for everyone else.</summary>
        public UserPageFriendDto? Friend { get; set; }
    }

    /// <summary>#144: what only a friend sees on the user page.</summary>
    public class UserPageFriendDto
    {
        public string FirstName { get; set; } = "";
        public string LastName { get; set; } = "";
        public DateTime? FriendsSince { get; set; }
        public bool ISharePhysicalLibrary { get; set; }
        public bool IShareEbooks { get; set; }
        public bool FriendSharesPhysicalLibrary { get; set; }
        public bool FriendSharesEbooks { get; set; }
    }
}
