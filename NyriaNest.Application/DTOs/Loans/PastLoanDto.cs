using NyriaNest.Domain.Enums;

namespace NyriaNest.Application.DTOs.Loans
{
    /// <summary>
    /// A book I borrowed from a friend and gave back (#85 10e, the Loans page's History). Worked out
    /// from the accepted request and the book's history, so nothing extra is stored.
    /// </summary>
    public class PastLoanDto
    {
        public int BookId { get; set; }
        public string BookTitle { get; set; } = "";
        public string BookAuthor { get; set; } = "";
        public string? CoverImagePath { get; set; }
        public BookTypeEnums BookType { get; set; }
        public string? OwnerUserName { get; set; }
        /// <summary>When the owner lent it (accepted the request).</summary>
        public DateTime LentOn { get; set; }
        /// <summary>The confirmed return: midnight of the confirmed day, or the moment it was confirmed if that was today.</summary>
        public DateTime ReturnedOn { get; set; }
    }
}
