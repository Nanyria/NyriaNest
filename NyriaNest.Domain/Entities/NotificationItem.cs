using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;
using NyriaNest.Domain.Enums;

namespace NyriaNest.Domain.Entities
{
    public class NotificationItem
    {
        [Key]
        public int Id { get; set; }

        [Required]
        public string UserId { get; set; } = null!;

        [ForeignKey("UserId")]
        public User User { get; set; } = null!;

        [Required]
        public string Message { get; set; } = null!;

        public bool IsRead { get; set; } = false;

        public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

        public NotificationType Type { get; set; } = NotificationType.BookRemoved;

        // The book this is about, if any. Becomes null when the book is deleted,
        // so the notification stays but no longer links anywhere.
        public int? BookId { get; set; }

        [ForeignKey("BookId")]
        public Book? Book { get; set; }

        // The person this is about, if any (#144: friend requests link to their page).
        // A deleted account stays as "Deleted user", which links nowhere.
        public string? RelatedUserId { get; set; }

        [ForeignKey("RelatedUserId")]
        public User? RelatedUser { get; set; }

        // The review this is about, if any (#189: the popup opens on it). No foreign key: SQL Server
        // allows only one cascading path from Users to this table, and without a cascade deleting a
        // review would fail. A deleted review leaves the id behind, and the popup just doesn't find it.
        public int? ReviewId { get; set; }
    }
}
