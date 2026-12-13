using System.ComponentModel.DataAnnotations;
using System.Text.Json.Serialization;

namespace NyriaNest.Domain.Entities
{
    public class ReviewItem
    {
        public int Id { get; set; }
        [Required]
        public string UserId { get; set; } = null!;
        [JsonIgnore]
        public User User { get; set; } = null!;

        // The work the review is of (#187): its copies share it
        public int WorkId { get; set; }
        [JsonIgnore]
        public Work Work { get; set; } = null!;

        // The copy that was reviewed; null once that copy is gone (the review stays with the work)
        public int? BookId { get; set; }
        [JsonIgnore]
        public Book? Book { get; set; }
        public string? ReviewHeader { get; set; }
        public string? ReviewText { get; set; }

        // Half stars, 1-10 (½-5 stars). Required for new reviews; null only on reviews from
        // before #187 that had text and no rating
        public int? Rating { get; set; }
        public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    }
}
