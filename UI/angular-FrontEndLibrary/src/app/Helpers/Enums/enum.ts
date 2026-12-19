// Enums travel as numbers, so this must match the backend's BookStatusEnum order exactly
export enum BookStatusEnum {
    Available,
    Reserved,
    CheckedOut,
    Returned,
    Overdue,
    Added,
    Lost,     // set by an admin
    Removed,  // set by an admin
    Ready,    // e-book with an EPUB; like Overdue, worked out and never stored
    NoFile,   // e-book without an EPUB; worked out too
}

export const BookStatusDisplayNames: { [key in BookStatusEnum]: string } = {
    [BookStatusEnum.Available]: 'Available',
    [BookStatusEnum.Reserved]: 'Reserved',
    [BookStatusEnum.CheckedOut]: 'Checked out',
    [BookStatusEnum.Returned]: 'Returned',
    [BookStatusEnum.Overdue]: 'Overdue',
    [BookStatusEnum.Added]: 'Added',
    [BookStatusEnum.Lost]: 'Lost',
    [BookStatusEnum.Removed]: 'Removed',
    [BookStatusEnum.Ready]: 'Ready',
    [BookStatusEnum.NoFile]: 'No file',
};

// A reader's own state for a book (#137). Never null: no saved row means NotStarted.
export enum ReadingStateEnum {
    NotStarted = 0,
    Reading = 1,
    Read = 2,
}

export const ReadingStateDisplayNames: Record<ReadingStateEnum, string> = {
    [ReadingStateEnum.NotStarted]: 'To read',
    [ReadingStateEnum.Reading]: 'Reading',
    [ReadingStateEnum.Read]: 'Read',
};
export enum GenreEnums {
    None,
    Fantasy,
    Children,
    Romance,
    Horror,
    Thriller,
    Mystery,
    ScienceFiction,
    NonFiction,
    Fiction,
    Biography,
    FeelGood,
    Poetry,
    SelfHelp,
    All,
}



export const GenreDisplayNames: Record<GenreEnums, string> = {
    [GenreEnums.All]: 'All books',
    [GenreEnums.None]: 'Not set',
    [GenreEnums.Fantasy]: 'Fantasy',
    [GenreEnums.Children]: 'Children & Young Adult',
    [GenreEnums.Romance]: 'Romance',
    [GenreEnums.Horror]: 'Horror',
    [GenreEnums.Thriller]: 'Thriller',
    [GenreEnums.Mystery]: 'Mystery',
    [GenreEnums.ScienceFiction]: 'Science Fiction',
    [GenreEnums.NonFiction]: 'Non-fiction',
    [GenreEnums.Fiction]: 'Fiction',
    [GenreEnums.Biography]: 'Biography',
    [GenreEnums.FeelGood]: 'Feelgood',
    [GenreEnums.Poetry]: 'Poetry',
    [GenreEnums.SelfHelp]: 'Self-help',
};
export enum BookTypeEnums {
    Undefined,
    Paperback,
    Hardcover,
    EBook,
    Audiobook,
}

export const BookTypeDisplayNames: { [key in BookTypeEnums]: string } = {
    [BookTypeEnums.Undefined]: 'Unspecified',
    [BookTypeEnums.Paperback]: 'Paperback',
    [BookTypeEnums.Hardcover]: 'Hardcover',
    [BookTypeEnums.EBook]: 'E-book',
    [BookTypeEnums.Audiobook]: 'Audiobook',
}

/** A book you can hand over: paperbacks and hardcovers (not audiobooks). Only friends'
 *  books are physical (the shared library is e-books only), so this alone tells a
 *  lendable book apart. The backend's rule is the same (BookVisibility, BookService). */
export function isPhysical(bookType: BookTypeEnums): boolean {
    return bookType === BookTypeEnums.Paperback || bookType === BookTypeEnums.Hardcover;
}

/** Free to borrow: on the shelf, or given back */
export function isAvailable(status: BookStatusEnum): boolean {
    return status === BookStatusEnum.Available || status === BookStatusEnum.Returned;
}

/** Lent out right now, overdue included */
export function isCheckedOut(status: BookStatusEnum): boolean {
    return status === BookStatusEnum.CheckedOut || status === BookStatusEnum.Overdue;
}

export enum LanguageEnums {
    Undefined,
    Swedish,
    English
}
export const LanguageDisplayNames: { [key in LanguageEnums]: string } = {
    [LanguageEnums.Undefined]: 'Unspecified',
    [LanguageEnums.Swedish]: 'Swedish',
    [LanguageEnums.English]: 'English'
}

// The numeric values of each enum, in order (TypeScript enums also hold their names)
const valuesOf = <T>(e: object): T[] => Object.values(e).filter((v) => typeof v === 'number') as T[];

export const genreValues = valuesOf<GenreEnums>(GenreEnums);
export const bookTypeValues = valuesOf<BookTypeEnums>(BookTypeEnums);
export const languageValues = valuesOf<LanguageEnums>(LanguageEnums);
// The genres a book can have: "None" (not set) and "All" (a filter) aren't real genres
export const realGenres = genreValues.filter((g) => g !== GenreEnums.None && g !== GenreEnums.All);

/** #136: a book's genres by name, A→Z, e.g. ["Children & Young Adult", "Fantasy"] */
export const genreNames = (genres: GenreEnums[]): string[] =>
    genres.map((g) => GenreDisplayNames[g]).sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }));

// Travels as a number: must match the backend's NotificationType exactly.
// Never change or reuse a number, only add at the end. Where each one leads: notification-links.ts.
export enum NotificationType {
    BookRemoved = 0,
    LoanRequested = 1,
    LoanRequestAnswered = 2,
    ReturnReminderDue = 3,
    LoanOverdue = 4,
    ReturnMarked = 5,
    ReturnConfirmed = 6,
    ReservationAvailable = 7,
    SharedLibraryRequestAnswered = 8,
    FriendRequestReceived = 9,
    FriendRequestAccepted = 10,
    FriendAddedBook = 11,
    BookLoanChangedByAdmin = 12,
    BookStatusChangedByAdmin = 13,
    SharingEnded = 14,
    LoanRequestAccepted = 15,
    LoanRequestQueued = 16,
    LoanDueDateChanged = 17,
    LoanExtensionRequested = 18,
    LoanExtensionAnswered = 19,
    ReviewRemovedByAdmin = 20,
    BookEditedByAdmin = 21,
    LoanEndedAccountDeleted = 22,
    FriendReviewed = 23,
}

// Travels as a number: must match the backend's ReviewReportReason (#190). 0 = none.
export enum ReviewReportReason {
    Spam = 1,
    RudeOrHurtful = 2,
    OffTopic = 3,
    Spoilers = 4,
    Other = 5,
}

// Travels as a number: must match the backend's FriendshipStatus (#84).
export enum FriendshipStatus {
    Pending = 0,
    Accepted = 1,
    Declined = 2,
}

// Travels as a number: must match the backend's BorrowRequestStatus (#85).
// Only Requested is open; the others are finished.
export enum BorrowRequestStatus {
    Requested = 0,
    Lent = 1,       // accepted: a normal loan
    Declined = 2,
    Cancelled = 3,  // by an admin, sharing ended, or the book taken down (old rows: also withdrawn)
    Expired = 4,    // the owner didn't answer within a month
    Queued = 5,     // lent to another friend; this one became a reservation
    Withdrawn = 6,  // the friend withdrew it (10f)
}
