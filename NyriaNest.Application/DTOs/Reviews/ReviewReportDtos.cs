using NyriaNest.Domain.Enums;

namespace NyriaNest.Application.DTOs.Reviews
{
    /// <summary>A reader reports a review (#190): POST api/reviews/{reviewId}/reports. Details are required for Other.</summary>
    public record ReportReviewRequestDto(ReviewReportReason Reason, string? Details);

    /// <summary>
    /// A review with open reports, in the admins' list (#190): GET api/admin/reported-reviews.
    /// The review as the feed shows it (book, writer, stars, text), then its open reports, oldest first.
    /// </summary>
    public class ReportedReviewDto
    {
        public FeedReviewDto Review { get; set; } = null!;
        public int ReportCount { get; set; }
        public List<ReviewReportDto> Reports { get; set; } = [];
    }

    /// <summary>One open report: why, who (admins only see this), and when.</summary>
    public class ReviewReportDto
    {
        public int Id { get; set; }
        public ReviewReportReason Reason { get; set; }
        public string? Details { get; set; }
        public string ReporterId { get; set; } = null!;
        public string ReporterUserName { get; set; } = null!;
        public DateTime CreatedAt { get; set; }
    }
}
