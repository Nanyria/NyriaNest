using NyriaNest.Domain.Enums;
using System.ComponentModel.DataAnnotations;

namespace NyriaNest.Application.DTOs.Books
{

    public class SlimBookDto
    {
        // Book Information
        [Required]
        [MaxLength(100)]
        public required string Title { get; set; }

        [Required]
        [MaxLength(75)]
        public required string Author { get; set; }
        public string? BookDescription { get; set; }
        public int PublicationYear { get; set; }
        public string? CoverImagePath { get; set; }

        // Classification
        // #136: 1 to 4, each once (checked by BookService)
        public List<GenreEnums> Genres { get; set; } = new();
        public BookTypeEnums BookType { get; set; }
        public LanguageEnums Language { get; set; }

    }
}

