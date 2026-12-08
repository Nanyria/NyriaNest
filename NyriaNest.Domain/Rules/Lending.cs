using NyriaNest.Domain.Enums;

namespace NyriaNest.Domain.Rules
{
    /// <summary>
    /// Which books are lent (#87): physical ones, paperbacks and hardcovers, as in BookVisibility.
    /// An e-book is read in the app by the friends it's shared with, so it's never lent,
    /// asked for, reserved (only a lent book is) or lost. Lending, borrow requests and the
    /// owner's "Mark as lost" all ask here.
    /// </summary>
    public static class Lending
    {
        public static bool IsLendable(BookTypeEnums type) =>
            type is BookTypeEnums.Paperback or BookTypeEnums.Hardcover;

        public const string NotLendableMessage = "E-books aren't lent: friends you share e-books with read them in the app.";
        public const string CantBeLostMessage = "E-books can't be lost. Delete the book if you no longer have it.";
    }
}
