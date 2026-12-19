using NyriaNest.Domain.Enums;

namespace NyriaNest.Application.DTOs.Reading
{
    /// <summary>PUT api/Book/{id}/reading-state (#137). Nullable so a missing state is a 400, not Not started.</summary>
    public class SetReadingStateRequest
    {
        public ReadingState? State { get; set; }
    }

    /// <summary>PUT api/Book/{id}/progress (#179): where I stopped in an e-book.</summary>
    public class SaveReadingPlaceRequest
    {
        public string? Cfi { get; set; }
        public double? Fraction { get; set; }
    }

    /// <summary>GET api/Book/{id}/progress (#179).</summary>
    public class ReadingPlaceDto
    {
        public string Cfi { get; set; } = "";
        public double? Fraction { get; set; }
        public DateTime UpdatedAt { get; set; }
    }

    /// <summary>
    /// My state and how far I've come with one book, for the lists (#137, #179), and when I last read
    /// or changed it (#64; null for a book I haven't touched). Outside the parentheses, so the lists
    /// that only want the state and the fraction can still take those two apart.
    /// </summary>
    public readonly record struct MyReading(ReadingState State, double? Fraction)
    {
        public DateTime? UpdatedAt { get; init; }
    }
}
