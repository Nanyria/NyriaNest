using NyriaNest.Domain.Enums;
using System.Text.Json.Serialization;

namespace NyriaNest.Domain.Entities
{
    // #136: one of a book's genres. A book has 1 to 4 (checked by BookService), each once:
    // BookId and Genre together are the key.
    public class BookGenre
    {
        public int BookId { get; set; }
        public GenreEnums Genre { get; set; }

        [JsonIgnore]
        public Book? Book { get; set; }
    }
}
