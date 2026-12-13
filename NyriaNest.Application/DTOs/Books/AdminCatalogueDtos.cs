using NyriaNest.Domain.Enums;

namespace NyriaNest.Application.DTOs.Books
{
    // Query string for GET /api/Book/catalogue. Every filter is optional.
    // Enums accept names in any case or numbers, e.g. ?status=checkedOut or ?status=2.
    public class AdminCatalogueQuery
    {
        public string? Q { get; set; }              // matches title or author
        public GenreEnums? Genre { get; set; }      // books that have this genre among theirs (#136)
        public BookTypeEnums? BookType { get; set; }
        public string? OwnerId { get; set; }        // only this user's own books (#63)

        // Worked out from loans, reservations and the admin status, not read from the
        // stored BookStatus (Overdue, for example, comes from the due date). Available is
        // for physical books; an e-book is Ready or NoFile, from its EPUB file (#83).
        // Returned and Added aren't states a book stays in, so they're rejected.
        public BookStatusEnum? Status { get; set; }

        public CatalogueSort Sort { get; set; } = CatalogueSort.TitleAsc;
        public int Page { get; set; } = 1;
        public int PageSize { get; set; } = 10;
    }

    public enum CatalogueSort
    {
        TitleAsc,
        TitleDesc,
        AuthorAsc,
        YearDesc,   // newest first
        YearAsc,    // oldest first
    }

    // Admin-only. Includes borrower details, so never return it from LibraryController.
    public class AdminBookDto
    {
        public int BookId { get; set; }
        public string Title { get; set; } = "";
        public string Author { get; set; } = "";
        public string? CoverImagePath { get; set; }
        public List<GenreEnums> Genres { get; set; } = new();
        public LanguageEnums Language { get; set; }
        public BookTypeEnums BookType { get; set; }
        public int PublicationYear { get; set; }
        public bool HasEpub { get; set; }

        public BookStatusEnum BookStatus { get; set; }
        public bool IsOverdue { get; set; }
        public string? BorrowerName { get; set; }
        public DateTime? DueDate { get; set; }

        // First person in the reservation queue, and when the book is expected
        // to reach them. An estimate, not a hold expiry: there's no hold time limit.
        public string? NextInLineName { get; set; }
        public DateTime? ExpectedDate { get; set; }

        // Removed or null (#134): a book can be Lost (BookStatus) and Removed at once
        public BookStatusEnum? AdminStatus { get; set; }

        public string? AdminStatusNotes { get; set; }

        // #83: whose book it is (the owner's username); both null = the shared library
        public string? OwnerId { get; set; }
        public string? OwnerName { get; set; }
    }
}
