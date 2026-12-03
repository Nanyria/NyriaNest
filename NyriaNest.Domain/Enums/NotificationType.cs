namespace NyriaNest.Domain.Enums
{
    /// <summary>
    /// What a notification is about, so the UI can pick an icon and a link.
    /// Saved as a number: never change or reuse a number, only add new types at the end.
    /// BookRemoved, BookLoanChangedByAdmin and BookStatusChangedByAdmin are sent today;
    /// the rest are reserved for the issues named on each.
    /// </summary>
    public enum NotificationType
    {
        /// <summary>A book the user was involved with was removed (#75).</summary>
        BookRemoved = 0,

        /// <summary>Someone asked to borrow the user's book (#85/#86).</summary>
        LoanRequested = 1,

        /// <summary>The owner declined the user's loan request, lent the book to someone else (the user is queued now),
        /// or the request expired or an admin cancelled it (#85/#86). Lending it to the user is <see cref="LoanRequestAccepted"/>.</summary>
        LoanRequestAnswered = 2,

        /// <summary>A borrowed book is due back soon (#78).</summary>
        ReturnReminderDue = 3,

        /// <summary>A borrowed book is past its due date (#78).</summary>
        LoanOverdue = 4,

        /// <summary>The borrower marked the user's book as returned; the owner confirms (#85/#86).</summary>
        ReturnMarked = 5,

        /// <summary>The owner confirmed the book is back (#85/#86).</summary>
        ReturnConfirmed = 6,

        /// <summary>A book the user reserved or queued for is now free.</summary>
        ReservationAvailable = 7,

        /// <summary>An admin approved or declined the user's shared library offer (#88/#89).</summary>
        SharedLibraryRequestAnswered = 8,

        /// <summary>Someone sent the user a friend request (#82/#84).</summary>
        FriendRequestReceived = 9,

        /// <summary>Someone accepted the user's friend request (#82/#84).</summary>
        FriendRequestAccepted = 10,

        /// <summary>A friend added a new book; will be possible to turn off (#82/#84).</summary>
        FriendAddedBook = 11,

        /// <summary>An admin lent or returned the user's own book, with a reason (#83).</summary>
        BookLoanChangedByAdmin = 12,

        /// <summary>An admin marked the user's own book as lost or removed, or restored it, with a reason (#83).</summary>
        BookStatusChangedByAdmin = 13,

        /// <summary>A friend stopped sharing their physical library (or the friendship ended), so the user's requests and reservations for their books were cancelled (#85).</summary>
        SharingEnded = 14,

        /// <summary>The owner lent the user the book they asked for (#85): it's on the user's loans now.
        /// Its own type, apart from <see cref="LoanRequestAnswered"/>, so the notification can lead to Loans.</summary>
        LoanRequestAccepted = 15,
    }
}
