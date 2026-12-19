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

        /// <summary>The user's loan request is finished: the owner declined it, it expired, or an admin cancelled it
        /// (#85/#86). Lending it to the user is <see cref="LoanRequestAccepted"/>, to someone else <see cref="LoanRequestQueued"/>.
        /// Before #85 step 10j a request queued behind someone else was this type too.</summary>
        LoanRequestAnswered = 2,

        /// <summary>A borrowed book is due back soon (#78).</summary>
        ReturnReminderDue = 3,

        /// <summary>A borrowed book is past its due date (#78).</summary>
        LoanOverdue = 4,

        /// <summary>The borrower marked the user's book as returned; the owner confirms (#85/#86).</summary>
        ReturnMarked = 5,

        /// <summary>The owner confirmed the book is back (#85/#86).</summary>
        ReturnConfirmed = 6,

        /// <summary>A book the user asked for while it was lent is back: their request is open again and the owner chooses (#85).</summary>
        ReservationAvailable = 7,

        /// <summary>An admin approved or declined the user's shared library offer (#88/#89).</summary>
        SharedLibraryRequestAnswered = 8,

        /// <summary>Someone sent the user a friend request (#82/#84).</summary>
        FriendRequestReceived = 9,

        /// <summary>Someone accepted the user's friend request (#82/#84).</summary>
        FriendRequestAccepted = 10,

        /// <summary>A friend added a book of their own that the user can see (#189). Off until the user
        /// turns it on in Settings. Opens the book's popup.</summary>
        FriendAddedBook = 11,

        /// <summary>An admin lent or returned the user's own book, with a reason (#83).</summary>
        BookLoanChangedByAdmin = 12,

        /// <summary>An admin marked the user's own book as lost or removed, or restored it, with a reason (#83).</summary>
        BookStatusChangedByAdmin = 13,

        /// <summary>A friend stopped sharing their physical library (or the friendship ended), so the user's requests for their books were cancelled (#85).
        /// Can be turned off in Settings (#189).</summary>
        SharingEnded = 14,

        /// <summary>The owner lent the user the book they asked for (#85): it's on the user's loans now.
        /// Its own type, apart from <see cref="LoanRequestAnswered"/>, so the notification can lead to Loans.</summary>
        LoanRequestAccepted = 15,

        /// <summary>The owner lent the book the user asked for to someone else (#85 10j): the request stays open
        /// (underneath it's queued until the book is back). Its own type, apart from <see cref="LoanRequestAnswered"/>,
        /// so the notification leads to the open requests, not their history.</summary>
        LoanRequestQueued = 16,

        /// <summary>The owner (or an admin) changed the due date of the book the user has borrowed (#133).
        /// Leads to the user's loans.</summary>
        LoanDueDateChanged = 17,
        /// <summary>The friend who has the owner's book asks to extend the loan (#149). Leads to Owned books.</summary>
        LoanExtensionRequested = 18,
        /// <summary>The owner (or an admin) approved or declined the user's request to extend a loan (#149).
        /// Leads to the user's loans.</summary>
        LoanExtensionAnswered = 19,

        /// <summary>An admin removed the user's review, or only its rating, with a reason (#50).</summary>
        ReviewRemovedByAdmin = 20,

        /// <summary>An admin edited the user's own book, with a reason (#93).</summary>
        BookEditedByAdmin = 21,

        /// <summary>The friend who had the user's book deleted their account, so the loan ended (#90).</summary>
        LoanEndedAccountDeleted = 22,

        /// <summary>A friend reviewed a work the user owns a copy of (#189). Opens the book's popup on the
        /// friend's review. Can be turned off in Settings.</summary>
        FriendReviewed = 23,
    }
}
