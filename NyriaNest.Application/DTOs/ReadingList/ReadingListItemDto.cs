using NyriaNest.Application.DTOs.Books;


namespace NyriaNest.Application.DTOs.ReadingList
{
    public class ReadingListItemDto
    {
        public string UserId { get; set; } = null!;
        public int BookId { get; set; }
        public SlimBookDto Book { get; set; } = null!;
        public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    }
}
