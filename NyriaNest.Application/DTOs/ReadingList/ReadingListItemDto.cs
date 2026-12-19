using NyriaNest.Application.DTOs.Books;
using NyriaNest.Domain.Enums;


namespace NyriaNest.Application.DTOs.ReadingList
{
    public class ReadingListItemDto
    {
        public string UserId { get; set; } = null!;
        public int BookId { get; set; }
        public SlimBookDto Book { get; set; } = null!;
        public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
        // #137, #179: my reading state (Not started when I haven't marked it) and how far into the
        // e-book I am, 0 to 1 (null without a saved place, and always for a physical book)
        public ReadingState ReadingState { get; set; }
        public double? ReadingFraction { get; set; }
        // #64: when I last read or changed my state of the book (null when I haven't), for the Home
        // page's "Currently reading" and the Reading list's "Recently read"
        public DateTime? LastReadAt { get; set; }
    }
}
