using NyriaNest.Domain.Enums;

namespace NyriaNest.Domain.Rules
{
    /// <summary>What one user knows about one book, as far as reading its EPUB goes.</summary>
    /// <param name="VisibleToMe">The book passes <see cref="BookVisibility.VisibleTo"/> for this user.</param>
    public readonly record struct EbookFacts(
        BookTypeEnums BookType, bool HasFile, bool IsMine, bool IsSharedLibrary, bool VisibleToMe, bool IsAdmin);

    /// <summary>
    /// Who may read an e-book in the app and who may download its file (#87, ADR 0003).
    /// The download endpoint and the Library's canRead / canDownload both ask here, so they can't disagree.
    /// - Read: an e-book with a file that I can see (the shared library, my own, a friend's who
    ///   shares e-books with me). Admins also read every shared-library e-book, even a removed one,
    ///   to check it; a member's e-book they only see, to remove it if it isn't allowed.
    /// - Download: only the owner, and admins for the shared library. With
    ///   Ebooks:ReadersCanDownload on (Development, until the in-app reader #27) anyone who can read.
    /// </summary>
    public static class EbookAccess
    {
        public static bool CanRead(EbookFacts book) =>
            book.BookType == BookTypeEnums.EBook && book.HasFile
            && (book.VisibleToMe || (book.IsAdmin && book.IsSharedLibrary));

        public static bool CanDownload(EbookFacts book, bool readersCanDownload) =>
            CanRead(book)
            && (book.IsMine || (book.IsAdmin && book.IsSharedLibrary) || readersCanDownload);
    }
}
