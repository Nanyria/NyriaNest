using NyriaNest.Domain.Enums;
using System.ComponentModel.DataAnnotations;
using System.Text.Json.Serialization;

namespace NyriaNest.Domain.Entities
{
    /// <summary>
    /// One reader's progress with one book (#137, #179): their own reading state, for any book they
    /// can see, and for an e-book where they stopped. Physical books have only the state; Cfi and
    /// Fraction stay empty. One row per reader and book; no row means NotStarted with no place.
    /// </summary>
    public class ReadingProgress
    {
        public const int CfiMaxLength = 500;

        public int Id { get; set; }

        [Required]
        public string UserId { get; set; } = null!;
        [JsonIgnore]
        public User User { get; set; } = null!;

        [Required]
        public int BookId { get; set; }
        [JsonIgnore]
        public Book Book { get; set; } = null!;

        public ReadingState State { get; set; } = ReadingState.NotStarted;

        /// <summary>Where the reader stopped in an e-book: the CFI from foliate-js's relocate event.</summary>
        [MaxLength(CfiMaxLength)]
        public string? Cfi { get; set; }

        /// <summary>
        /// How far into the e-book, 0 to 1. Opens the book near the same place when the CFI no longer
        /// fits, e.g. after the EPUB file was replaced, and shows how far the reader has come.
        /// </summary>
        public double? Fraction { get; set; }

        public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
    }
}
