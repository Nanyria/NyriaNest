using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;
using System.Text.Json.Serialization;

namespace NyriaNest.Domain.Entities
{
    public class CheckedOutItem
    {
        [Key]
        public int Id { get; set; }
        // #83: a loan goes to a member (UserId) or to someone without an account
        // (BorrowerName), exactly one of them (a check constraint in AppDbContext)
        [ForeignKey("User")]
        public string? UserId { get; set; }
        [JsonIgnore]
        public User? User { get; set; }
        [MaxLength(100)]
        public string? BorrowerName { get; set; }
        [ForeignKey("Book")]
        public int BookId { get; set; }
        [JsonIgnore]
        public Book Book { get; set; } = null!;
        public DateTime CheckOutDate { get; set; }
        public DateTime ReturnDate { get; set; }
        // #133, the daily job: when the friend was reminded the book is due soon, and when the owner
        // was told it's overdue. Once per due date: changing the due date clears both.
        public DateTime? DueSoonReminderSentAt { get; set; }
        public DateTime? OverdueNoticeSentAt { get; set; }

        // #85: a friend reports the book returned, with the date they gave it back. It isn't a
        // return until the owner confirms (and may change the date); then the loan is removed.
        public DateTime? ReportedReturnedDate { get; set; }

        // #85: when the owner was last reminded about an unconfirmed return (every 14 days)
        public DateTime? ReturnReminderSentAt { get; set; }

        // #149: the friend asks to extend the loan until this date (midnight UTC), and when they
        // asked. One open request per loan: asking again replaces it; an answer clears both, and the
        // request ends with the loan.
        public DateTime? RequestedDueDate { get; set; }
        public DateTime? ExtensionRequestedAt { get; set; }
    }
}
