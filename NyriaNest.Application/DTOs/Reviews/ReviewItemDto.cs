using NyriaNest.Application.Common;
using NyriaNest.Application.DTOs.Books;
using NyriaNest.Domain.Enums;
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
        // #190: the one asking has reported it (the card shows "Reported"). Not set in the feed.
        public bool ReportedByMe { get; set; }
    }

    /// <summary>
    /// One review in the feed (#194), GET api/reviews: a user's review as in their list, with who
    /// wrote it for the card's picture and link to their page (#144). BookId is always set: the
    /// feed only has reviews of works with a copy the viewer can get.
    /// </summary>
    public class FeedReviewDto : UserReviewDto
    {
        public string UserId { get; set; } = null!;
        public string UserName { get; set; } = null!;
        public string? ProfilePictureUrl { get; set; }
    }

    /// <summary>
    /// A page of the feed (#194). AnyBooksToGet tells an empty page apart: no books I can get
    /// at all ("No books I can get yet"), or only none that match the filters.
    /// </summary>
    public class ReviewFeedDto : PagedResult<FeedReviewDto>
    {
        public bool AnyBooksToGet { get; set; }
    }

    /// <summary>The feed's search, filters, sort and page, from the URL (#194).</summary>
    public class ReviewFeedQuery
    {
        public string? Q { get; set; }                  // title, author, heading or text
        public int? Rating { get; set; }                // whole stars: that many or more; 5 = 5 only
        public GenreEnums? Genre { get; set; }          // one genre, on any copy I can get
        public ReviewFeedFrom From { get; set; } = ReviewFeedFrom.Everyone;
        public bool IncludeRatingsOnly { get; set; }    // also reviews with stars and no words
        public bool IncludeRead { get; set; }           // also works I've marked Read
        public ReviewFeedSort Sort { get; set; } = ReviewFeedSort.Rating;
        public int Page { get; set; } = 1;
        public int PageSize { get; set; } = 10;
    }

    public enum ReviewFeedFrom
    {
        Everyone,
        Friends,
    }

    public enum ReviewFeedSort
    {
        Rating,     // Top rated: the review's stars, then newest
        Newest,
        Reviews,    // Most reviewed: the work's number of readers who reviewed it, then newest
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
        // #190: the one asking has reported it (the card shows "Reported")
        public bool ReportedByMe { get; set; }
    }
}
