namespace NyriaNest.Application.DTOs.Users
{
    /// <summary>
    /// One row in a user's timeline for admins (#50): something the user did (a history row under
    /// their id) or a borrow request they sent (one row per request, with its current status).
    /// </summary>
    public class UserActivityItemDto
    {
        /// <summary>"loans", "reservations", "requests" or "other": the words the type filter takes.</summary>
        public string Type { get; set; } = "";
        public DateTime? Timestamp { get; set; }
        public int BookId { get; set; }
        public string BookTitle { get; set; } = "";
        /// <summary>The book status of a history row (e.g. CheckedOut), or the status of a request (e.g. Declined).</summary>
        public string Status { get; set; } = "";
        public string? Notes { get; set; }
        /// <summary>A request row's borrow request, for admin-cancel (#63); null on other rows.</summary>
        public int? RequestId { get; set; }
    }

    /// <summary>The kinds of row in a user's timeline; the filter's words are their lower-case names.</summary>
    public enum UserActivityType
    {
        Loans,
        Reservations,
        Requests,
        Other,
    }
}
