using System.ComponentModel.DataAnnotations;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;

namespace NyriaNest.Domain.Entities
{
    /// <summary>
    /// A book as a work, whatever the copy (#187): books with the same title and author, case and
    /// extra spaces ignored, belong to one work and share its reviews and ratings. A work stays when
    /// its last copy goes, so its reviews show again on the next copy. An ISBN can come later.
    /// </summary>
    public class Work
    {
        public int WorkId { get; set; }

        // As the first copy spelled them, for showing
        [MaxLength(100)]
        public required string Title { get; set; }
        [MaxLength(75)]
        public required string Author { get; set; }

        // What the copies are matched on (Normalize); unique together
        [MaxLength(100)]
        public required string NormalizedTitle { get; set; }
        [MaxLength(75)]
        public required string NormalizedAuthor { get; set; }

        [JsonIgnore]
        public List<Book> Books { get; set; } = new();
        [JsonIgnore]
        public List<ReviewItem> Reviews { get; set; } = new();

        /// <summary>Lower case, trimmed, every run of whitespace one space.</summary>
        public static string Normalize(string text) =>
            Regex.Replace(text.Trim(), @"\s+", " ").ToLowerInvariant();

        public static Work For(string title, string author) => new()
        {
            Title = title.Trim(),
            Author = author.Trim(),
            NormalizedTitle = Normalize(title),
            NormalizedAuthor = Normalize(author),
        };

        public bool Matches(string title, string author) =>
            NormalizedTitle == Normalize(title) && NormalizedAuthor == Normalize(author);
    }
}
