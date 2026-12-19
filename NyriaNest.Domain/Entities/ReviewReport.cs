using NyriaNest.Domain.Enums;

namespace NyriaNest.Domain.Entities
{
    /// <summary>
    /// A reader's report of a review (#190): one per reader and review. Open until an admin keeps
    /// the review (KeptAt set); deleting the review deletes its reports. A report hides nothing.
    /// </summary>
    public class ReviewReport
    {
        public const int DetailsMaxLength = 300;

        public int Id { get; set; }

        public int ReviewId { get; set; }
        public ReviewItem Review { get; set; } = null!;

        public string ReporterId { get; set; } = null!;
        public User Reporter { get; set; } = null!;

        public ReviewReportReason Reason { get; set; }

        // Optional, required for Other; at most DetailsMaxLength characters
        public string? Details { get; set; }

        public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

        // Set when an admin keeps the review: the report is closed. Null = open.
        public DateTime? KeptAt { get; set; }
        public string? KeptById { get; set; }
    }
}
