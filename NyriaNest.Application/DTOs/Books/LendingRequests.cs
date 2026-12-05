using System.ComponentModel.DataAnnotations;

namespace NyriaNest.Application.DTOs.Books
{
    /// <summary>
    /// The body of POST api/my/books/{id}/lend (#83). Exactly one borrower: a member's user id
    /// or the name of someone without an account. A user id is refused: friends borrow by asking (#85).
    /// The name is trimmed, then checked (not blank, at most 100), so it has no attributes here.
    /// LentOn is for recording a loan after the fact: today or earlier, today when left out.
    /// DueDate (#133): not before the lend date; the lend date + 1 month when left out.
    /// </summary>
    public record LendBookRequest(string? BorrowerUserId, string? BorrowerName, DateOnly? LentOn, DateOnly? DueDate = null);

    /// <summary>
    /// The body of POST api/my/books/{id}/return (#83), optional. ReturnedOn: today or earlier,
    /// not before the book was lent, today when left out.
    /// </summary>
    public record ReturnBookRequest(DateOnly? ReturnedOn);

    /// <summary>
    /// The body of POST api/Book/{id}/lend: the owner's request plus a reason, required when
    /// the admin isn't the book's owner. It goes into the history and the owner's notification.
    /// </summary>
    public record AdminLendBookRequest(
        string? BorrowerUserId,
        string? BorrowerName,
        DateOnly? LentOn,
        [MaxLength(BookChangeReason.MaxLength)] string? Reason,
        DateOnly? DueDate = null);

    /// <summary>The body of POST api/Book/{id}/return: the owner's request plus a reason, as for lending.</summary>
    public record AdminReturnBookRequest(
        DateOnly? ReturnedOn,
        [MaxLength(BookChangeReason.MaxLength)] string? Reason);

    /// <summary>
    /// The body of PUT api/my/books/{id}/due-date (#133): the ongoing loan's new due date,
    /// not before the book was lent. A passed date is fine: the loan is then overdue.
    /// </summary>
    public record ChangeDueDateRequest([Required] DateOnly? DueDate);

    /// <summary>The body of PUT api/Book/{id}/due-date: the owner's request plus a reason, as for lending.</summary>
    public record AdminChangeDueDateRequest(
        [Required] DateOnly? DueDate,
        [MaxLength(BookChangeReason.MaxLength)] string? Reason);

    /// <summary>
    /// The body of PUT api/UserActions/request-extension/{bookId} (#149): the friend asks to extend
    /// the loan until this date, after the current due date.
    /// </summary>
    public record RequestExtensionRequest([Required] DateOnly? DueDate);

    /// <summary>
    /// The body of PUT api/my/books/{id}/extension/approve (#149), optional: left out, the date the
    /// friend asked for; otherwise the owner's own date, with #133's rules.
    /// </summary>
    public record ApproveExtensionRequest(DateOnly? DueDate);

    /// <summary>The body of PUT api/Book/{id}/extension/approve: the owner's request plus a reason, as for lending.</summary>
    public record AdminApproveExtensionRequest(
        DateOnly? DueDate,
        [MaxLength(BookChangeReason.MaxLength)] string? Reason);

    /// <summary>The body of PUT api/Book/{id}/extension/decline: a reason, unless it's the admin's own book.</summary>
    public record AdminDeclineExtensionRequest(
        [MaxLength(BookChangeReason.MaxLength)] string? Reason);

    public static class BorrowerNameLimit
    {
        public const int MaxLength = 100; // CheckedOutItem.BorrowerName's column
    }
}
