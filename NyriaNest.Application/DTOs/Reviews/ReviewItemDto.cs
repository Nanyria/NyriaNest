using NyriaNest.Application.DTOs.Books;
using System.ComponentModel.DataAnnotations;

namespace NyriaNest.Application.DTOs.Reviews
{
    public class ReviewItemDto
    {
        public int Id { get; set; }
        public string UserId { get; set; } = null!;
        // The copy reviewed; null once it's gone (the review stays with the work, #187)
        public int? BookId { get; set; }
        public SlimBookDto? Book { get; set; }
        public string? ReviewHeader { get; set; }
        public string? ReviewText { get; set; }
        // Half stars, 1-10 (#187); null only on old reviews without stars
        public int? Rating { get; set; }
        public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    }

    /// <summary>
    /// One review in a user's list (#188): GET api/users/{userName}/reviews, their user page and
    /// my own list. The title and author are the work's, so a review whose copy is gone still has
    /// them. BookId (and the cover) only when the one asking can see the copy: otherwise there's
    /// no book to open, and a private copy isn't given away.
    /// </summary>
    public class UserReviewDto
    {
        public int Id { get; set; }
        // Rereads share it: the list marks the later reviews of a work
        public int WorkId { get; set; }
        public string Title { get; set; } = null!;
        public string Author { get; set; } = null!;
        public int? BookId { get; set; }
        public string? CoverImagePath { get; set; }
        public string? ReviewHeader { get; set; }
        public string? ReviewText { get; set; }
        // Half stars, 1-10; null only on old reviews without stars
        public int? Rating { get; set; }
        public DateTime CreatedAt { get; set; }
    }

    /// <summary>
    /// Writing or changing a review (#187): POST api/books/{bookId}/reviews, PUT api/reviews/{id}.
    /// The author is the logged-in user and the date is the server's, so neither is in here.
    /// </summary>
    public class ReviewRequestDto
    {
        // Half stars: 1 = ½ star, 10 = 5 stars. Required: a review always has stars.
        [Required(ErrorMessage = "Give the book a rating.")]
        [Range(1, 10, ErrorMessage = "A rating is ½ to 5 stars (1-10).")]
        public int? Rating { get; set; }
        public string? ReviewHeader { get; set; }
        public string? ReviewText { get; set; }
    }

    /// <summary>A review in a book's list: everyone's reviews of the book's work (#187).</summary>
    public class BookReviewDto
    {
        public int Id { get; set; }
        // For "Your review" and the link to the reviewer's page (#144)
        public string UserId { get; set; } = null!;
        public string UserName { get; set; } = null!;
        public string? ReviewHeader { get; set; }
        public string? ReviewText { get; set; }
        public int? Rating { get; set; }
        public DateTime CreatedAt { get; set; }
    }
}
