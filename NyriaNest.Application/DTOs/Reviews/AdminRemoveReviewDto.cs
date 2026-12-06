using System.ComponentModel.DataAnnotations;
using NyriaNest.Application.DTOs.Books;

namespace NyriaNest.Application.DTOs.Reviews
{
    /// <summary>An admin removes someone's review or rating (#50): the reason, which the author is told.</summary>
    public record AdminRemoveReviewDto([MaxLength(BookChangeReason.MaxLength)] string? Reason);
}
