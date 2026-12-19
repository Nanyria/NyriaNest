using NyriaNest.Domain.Enums;

namespace NyriaNest.Application.DTOs.Notifications
{
    public class NotificationItemDto
    {
        public int Id { get; set; }
        public string UserId { get; set; } = null!;
        public string Message { get; set; } = null!;
        public bool IsRead { get; set; } = false;
        public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
        public NotificationType Type { get; set; }

        // Null when the notification isn't about a book, or the book has been deleted
        public int? BookId { get; set; }

        // #189: the book's title as it is now, so the page can make it a link in the message
        public string? BookTitle { get; set; }

        // #144: the person this is about, for a link to their page; "Deleted user" once their
        // account is deleted, null when it isn't about a person
        public string? RelatedUserName { get; set; }

        // #189: the review this is about, so the book's popup can open on it
        public int? ReviewId { get; set; }
    }
}
