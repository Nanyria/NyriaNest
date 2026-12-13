using NyriaNest.Domain.Enums;
using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;
using System.Text.Json.Serialization;
namespace NyriaNest.Domain.Entities
{
    public class Book
    {
        //Identiy
        [Key]
        public int BookId { get; set; }
        [Required]

        // Book Information
        [MaxLength(100)]
        public required string Title { get; set; }

        [Required]
        [MaxLength(75)]
        public required string Author { get; set; }
        public string? BookDescription { get; set; }
        public int PublicationYear { get; set; }
        // The cover's URL: a pasted URL, or for an upload "api/Library/{bookId}/cover?v=…" (#37)
        public string? CoverImagePath { get; set; }
        // Where an uploaded cover's file is stored; null for a pasted URL. Never sent to the browser.
        public string? CoverImageKey { get; set; }

        // Classification
        // #136: 1 to 4 genres, in their own table
        public List<BookGenre> Genres { get; set; } = new();
        public BookTypeEnums BookType { get; set; }
        public LanguageEnums Language { get; set; }

        // Library Status
        public required BookStatusEnum BookStatus { get; set; }
        public DateTime AvailabilityDate { get; set; }
        public DateTime DateAdded { get; set; } = DateTime.UtcNow;

        // Storage key for the EPUB file, e.g. "42/3f9a....epub". Never sent to clients.
        [JsonIgnore]
        [MaxLength(200)]
        public string? EpubFileKey { get; set; }

        // What clients see instead of the key
        [NotMapped]
        public bool HasEpub => EpubFileKey != null;

        // The uploaded file's original name and size in bytes, shown on the edit page.
        // Null for files uploaded before these were stored.
        [MaxLength(255)]
        public string? EpubFileName { get; set; }
        public long? EpubFileSize { get; set; }

        // The work this copy is of (#187), set from the title and author whenever the book is saved
        public int WorkId { get; set; }
        [JsonIgnore]
        public Work? Work { get; set; }

        // Navigation properties
        // The reviews written from this copy; a work's reviews are Work.Reviews
        public List<ReviewItem> Reviews { get; set; } = new();
        public List<StatusHistoryItem> StatusHistory { get; set; } = new();
        public List<ReservationItem> Reservations { get; set; } = new();
        public CheckedOutItem? CheckedOutBy { get; set; }

        // Set only by an admin, and only to Removed. When set, it wins over loans and reservations.
        // Lost isn't kept here (#134): it's BookStatus itself, which GetBookStatus leaves alone.
        public BookStatusEnum? AdminStatus { get; set; }
        public DateTime? AdminStatusSetAt { get; set; }
        [MaxLength(500)]
        public string? AdminStatusNotes { get; set; }

        // #83: who owns this book. Null = the shared library (e-books only, ADR 0004);
        // physical books always have an owner.
        public string? OwnerId { get; set; }
        [JsonIgnore]
        public User? Owner { get; set; }

    }
}
