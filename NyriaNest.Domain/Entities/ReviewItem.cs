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

        [Required]
        public int BookId { get; set; }
        [JsonIgnore]
        public Book Book { get; set; } = null!;
        public string? ReviewHeader { get; set; }
        public string? ReviewText { get; set; }
        public RatingItem? RatingItem { get; set; }
        public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    }
}
