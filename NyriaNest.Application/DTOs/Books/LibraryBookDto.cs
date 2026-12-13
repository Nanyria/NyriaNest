using NyriaNest.Domain.Enums;
using System.Text.Json.Serialization;

namespace NyriaNest.Application.DTOs.Books
{
    // What the public library list needs. No other users' IDs or loan details.
    public class LibraryBookDto
    {
        // Identity
        public int BookId { get; set; }

        // Book info
        public string Title { get; set; } = "";
        public string Author { get; set; } = "";
        public string? BookDescription { get; set; }
        public int PublicationYear { get; set; }

        // Classification
        public List<GenreEnums> Genres { get; set; } = new();
        public BookTypeEnums BookType { get; set; }
        public LanguageEnums Language { get; set; }

        // Library status
        public BookStatusEnum BookStatus { get; set; }
        public DateTime AvailabilityDate { get; set; }
        public DateTime DateAdded { get; set; }

        // Files
        public string? CoverImagePath { get; set; }
        public bool HasEpub { get; set; }

        // Aggregates (computed in the query)
        // #187: the work's, counting each reader's latest rating; in half stars (1-10)
        public int RatingCount { get; set; }
        public double? AverageRating { get; set; }
        public int ReservationCount { get; set; }

        // Only about the logged-in user (false/null when not logged in)
        public bool IsMine { get; set; }
        // #87: whether I may read the e-book in the app, and download its file (EbookAccess)
        public bool CanRead { get; set; }
        public bool CanDownload { get; set; }
        // For CanRead / CanDownload only; the page tells the shared library by OwnerName
        [JsonIgnore]
        public bool IsSharedLibrary { get; set; }
        // #85: who owns the book, for the owner tag on friends' books. Null for the shared library.
        public string? OwnerName { get; set; }
        // #85: the owner's picture for the avatar on friends' books. Null when they have none
        // (the page shows the default picture) or for the shared library.
        public string? OwnerProfilePictureUrl { get; set; }
        // #85: when the current loan is due ("expected back"); null when nobody has the book.
        // Not AvailabilityDate, which is when the last one in the queue would get it.
        public DateTime? ExpectedBackDate { get; set; }
        public bool IsCheckedOutByMe { get; set; }
        public bool IsReservedByMe { get; set; }
        public DateTime? MyReservationAvailableDate { get; set; }
        // 1 = next in line; null when I haven't reserved the book
        public int? MyQueuePosition { get; set; }
        // #85: my open request to borrow it (to withdraw it); null when I haven't asked or it was answered
        public int? MyRequestId { get; set; }
        // #137, #179: my reading state (Not started when I haven't marked it) and how far into the
        // e-book I am, 0 to 1 (null without a saved place, and always for a physical book)
        public ReadingState ReadingState { get; set; }
        public double? ReadingFraction { get; set; }
    }
}