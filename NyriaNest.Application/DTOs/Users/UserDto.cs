using NyriaNest.Application.DTOs.History;
using NyriaNest.Application.DTOs.ReadingList;
using NyriaNest.Application.DTOs.Reviews;
using System.ComponentModel.DataAnnotations;

namespace NyriaNest.Application.DTOs.Users
{
    public class UserDto
    {
        public string UserId { get; set; } = null!;
        public required string UserName { get; set; }
        public required string FirstName { get; set; }
        public required string LastName { get; set; }

        public required string Email { get; set; }
        // No Password: a user's password (or its hash) is never sent to a client
        public string? ProfilePictureUrl { get; set; } // or ProfilePictureName
        [MaxLength(500)]
        public string? Bio { get; set; }
        public required string Role { get; set; }
        public DateTime CreatedAt { get; set; } // when the account was made, UTC (#127)
        public List<ReadingListItemDto> ReadList { get; set; } = new List<ReadingListItemDto>();
        public List<ReviewItemDto> Reviews { get; set; } = new List<ReviewItemDto>();
        public List<CheckedOutItemDto> CheckedOutBooks { get; set; } = new List<CheckedOutItemDto>();
        public List<ReservationItemDto> ReservedBooks { get; set; } = new List<ReservationItemDto>();
        public List<StatusHistoryItemDto> UserHistory { get; set; } = new List<StatusHistoryItemDto>();

    }
}

