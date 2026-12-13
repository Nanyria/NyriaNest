using NyriaNest.Domain.Enums;

namespace NyriaNest.Application.DTOs.Books
{
    /// <summary>
    /// What the edit book page loads (GET api/Book/{id}): the editable fields from
    /// SlimBookDto, plus what only the server sets. The page still sends back a plain
    /// SlimBookDto, so a client can't set the EPUB fields (#76).
    /// </summary>
    public class EditBookDto : SlimBookDto
    {
        public int BookId { get; set; }
        public bool HasEpub { get; set; }
        public string? EpubFileName { get; set; }
        public long? EpubFileSize { get; set; }

        // #83: whose book it is (the owner's username); both null = the shared library.
        // The admin edit page asks for a reason when the book is someone else's.
        public string? OwnerId { get; set; }
        public string? OwnerName { get; set; }
    }

    /// <summary>
    /// A book on My library (GET api/my/books): the edit fields plus where the book is.
    /// The loan fields are null when it's on the owner's shelf (#83).
    /// </summary>
    public class MyBookDto : EditBookDto
    {
        public BookStatusEnum BookStatus { get; set; }
        // #137, #179: my reading state (Not started when I haven't marked it) and how far into the
        // e-book I am, 0 to 1 (null without a saved place, and always for a physical book)
        public ReadingState ReadingState { get; set; }
        public double? ReadingFraction { get; set; }
        // Removed by an admin: hidden everywhere else, but the owner still sees it here.
        // A lost book is BookStatus Lost instead (#134).
        public BookStatusEnum? AdminStatus { get; set; }
        public string? LentTo { get; set; }
        // A friend on NyriaNest has it (they're told if it's deleted), not a name the owner wrote in
        public bool LentToFriend { get; set; }
        public DateTime? LentOn { get; set; }
        public DateTime? DueDate { get; set; }
        // #85: the friend says they returned it on this date; the owner hasn't confirmed yet
        public DateTime? ReportedReturnedDate { get; set; }
        // #149: the friend asks to extend the loan until this date; the owner hasn't answered yet
        public DateTime? RequestedDueDate { get; set; }
        // #153: the friends in the queue for it (their usernames), first in the queue first
        public List<string> WaitingFriends { get; set; } = [];
        // The "Added" column on My owned books
        public DateTime DateAdded { get; set; }
    }
}
