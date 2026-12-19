
import {
  GenreEnums,
  BookStatusEnum,
  BookTypeEnums,
  LanguageEnums,
  NotificationType,
  FriendshipStatus,
  BorrowRequestStatus,
  ReadingStateEnum, ReviewReportReason } from '../Helpers/Enums/enum';

// Book interfaces
export interface Book {
  bookId: string;
  title: string;
  author: string;
  genres: GenreEnums[];
  language: LanguageEnums;  
  publicationYear: string;
  bookDescription?: string;
  coverImagePath?: string;
  hasEpub: boolean;
  // Null for files uploaded before the name and size were stored
  epubFileName?: string | null;
  epubFileSize?: number | null;
  bookStatus: BookStatusEnum;
  bookType: BookTypeEnums;
  availabilityDate: Date;
  dateAdded: string; // ISO string (DateTime in C#)

  reviews?: string[];
  statusHistory: StatusHistoryItem[];
  reservations: ReservationItem[];
  checkedOutBy?: CheckedOutItem;
}

//Delete later, not used in the project
export interface UpdateBookDto {
  bookId: string;
  title: string;
  author: string;
  genres: GenreEnums[];
  language: LanguageEnums;  
  publicationYear: string;
  bookDescription?: string;
  coverImagePath?: string;
  bookStatus: BookStatusEnum;
  bookType: BookTypeEnums;
}
export interface SlimBookDto {
  title: string;
  author: string;
  genres: GenreEnums[];
  publicationYear: string;
  bookDescription?: string;
  bookType?: BookTypeEnums;
  language: LanguageEnums;
  coverImagePath?: string;
  // availabilityDate?: Date;

}

// What the edit book page loads (GET api/Book/{id}): no loans, reservations or reviews
export interface EditBookDto {
  bookId: string;
  title: string;
  author: string;
  bookDescription?: string;
  publicationYear: string;
  coverImagePath?: string;
  genres: GenreEnums[];
  bookType: BookTypeEnums;
  language: LanguageEnums;
  hasEpub: boolean;
  epubFileName?: string | null;
  epubFileSize?: number | null;
  // Whose book it is (#83): the owner's id and username; null = the shared library
  ownerId?: string | null;
  ownerName?: string | null;
}

// A book on My owned books (GET api/my/books, #83). The loan fields are null
// when it's on the owner's shelf. Dates come without "Z": they're UTC.
export interface MyBook extends Omit<EditBookDto, 'bookId'> {
  bookId: number;
  bookStatus: BookStatusEnum;
  adminStatus: BookStatusEnum.Removed | null; // set by an admin; Lost is bookStatus (#134)
  lentTo: string | null;
  lentToFriend: boolean; // a friend on NyriaNest has it, not a name the owner wrote in
  lentOn: string | null;
  dueDate: string | null;
  reportedReturnedDate: string | null; // the borrower says it's back (#85); the owner confirms
  requestedDueDate: string | null; // the friend requests an extension until this day (#149); the owner answers
  waitingFriends: string[]; // the friends in the queue for it, first in the queue first (#153)
  dateAdded: string;
  readingState: ReadingStateEnum; // my own state (#137)
  readingFraction: number | null; // how far I am in the e-book, 0–1; null = no place saved (#179)
}

// Where I stopped in an e-book (PUT/GET api/Book/{id}/progress, #179): foliate-js's CFI, and how
// far in (0–1) to fall back on when the CFI no longer fits the file
export interface ReadingPlace {
  cfi: string;
  fraction: number;
}

// How much of my e-book storage my EPUB files use (GET api/my/books/storage, #87)
export interface EbookStorageDto {
  usedBytes: number;
  limitBytes: number;
}

export interface LibraryBook {
  bookId: string;
  title: string;
  author: string;
  genres: GenreEnums[];
  language: LanguageEnums;
  publicationYear: string;
  bookDescription?: string;
  coverImagePath?: string;
  hasEpub: boolean;
  bookStatus: BookStatusEnum;
  bookType: BookTypeEnums;
  availabilityDate: string;
  dateAdded: string;

  // #187: the work's (same title and author), counting each reader's latest rating;
  // averageRating is in half stars (1–10), so divide by 2 for stars
  ratingCount: number;
  averageRating: number | null;
  reservationCount: number;

  // My own book (false for shared books and for visitors)
  isMine: boolean;
  // #87: whether I may read the e-book in the app, and download its file (the API's
  // EbookAccess rule). Both false for visitors and for physical books.
  canRead: boolean;
  canDownload: boolean;
  isCheckedOutByMe: boolean;
  isReservedByMe: boolean;
  myReservationAvailableDate: string | null;

  // My own reading (#137, #179). NotStarted and null for visitors.
  readingState: ReadingStateEnum;
  readingFraction: number | null; // 0–1; null = no place saved

  // Friends' books (#85)
  ownerName: string | null;        // whose book it is; null for the shared library
  ownerProfilePictureUrl: string | null; // the owner's avatar; null = show the default picture
  myQueuePosition: number | null;  // 1 = next in line; null when I haven't reserved it
  myRequestId: number | null;      // my open request to borrow it; null when I haven't asked or it was answered
  expectedBackDate: string | null; // when the current loan is due; null when nobody has it
                                   // (not availabilityDate, which moves with the queue)
}

// A friend's request to borrow a book (#85), as GET api/borrow-requests/incoming
// (the owner's side) and /mine (the friend's side) list them, longest waiting first
export interface BorrowRequest {
  id: number;
  bookId: number;
  bookTitle: string;
  bookAuthor: string;
  coverImagePath: string | null;
  ownerUserName: string;
  borrowerId: string;
  borrowerUserName: string;
  status: BorrowRequestStatus;
  requestedAt: string; // "waiting since": when they asked, or reserved if the queue opened it
  availableAt: string; // when the book became free for this request
  answeredAt: string | null;
}

// One of my reservations, as GET api/UserActions/reserved lists them. Since #85 a
// friend's lent book is "requested" to the friend: no place in line is shown.
export interface MyReservation {
  id: number;
  bookId: number;
  book: { title: string; author: string; coverImagePath: string | null };
  reservationDate: string;          // "waiting since"
  ownerUserName: string | null;     // null for a shared-library book
  expectedBackDate: string | null;  // when the current loan is due
}

// One of my current loans, as GET api/UserActions/checkedout lists them (#65, #85).
export interface MyLoan {
  id: number;
  bookId: number;
  // bookType: only a physical book is handed back, so only it can be reported returned
  book: { title: string; author: string; coverImagePath: string | null; bookType: BookTypeEnums };
  checkOutDate: string;
  returnDate: string;                   // due date
  ownerUserName: string | null;         // null for a shared-library book
  reportedReturnedDate: string | null;  // I reported it returned; the owner hasn't confirmed yet
  requestedDueDate: string | null;      // I requested an extension until this day; the owner hasn't answered yet (#149)
}

// A book I borrowed from a friend and gave back (#85 10e, GET api/UserActions/loan-history)
export interface PastLoan {
  bookId: number;
  bookTitle: string;
  bookAuthor: string;
  coverImagePath: string | null;
  bookType: BookTypeEnums;
  ownerUserName: string | null;
  lentOn: string;
  returnedOn: string;  // the confirmed day (midnight), or the moment it was confirmed if that was the same day
}

// A review of a book's work, by anyone (GET api/books/{bookId}/reviews, #187).
// rating: half stars, 1–10 (1 = ½★); null only on old reviews from before #187.
export interface BookReview {
  id: number;
  userId: string;
  userName: string;
  reviewHeader: string | null;
  reviewText: string | null;
  rating: number | null;
  createdAt: string;
  reportedByMe: boolean; // #190: I've reported it (the menu shows "Reported")
}

// One review in a user's list (GET api/users/{userName}/reviews, #188): their user page and
// my own list. Title and author are the work's, so they're there when the copy is gone.
// bookId (and the cover) only when I can see the copy: null = nothing to open.
// workId: rereads share it, so the later reviews of a work can be marked.
export interface UserPageReview {
  id: number;
  workId: number;
  title: string;
  author: string;
  bookId: number | null;
  coverImagePath: string | null;
  reviewHeader: string | null;
  reviewText: string | null;
  rating: number | null; // half stars, 1–10; null on old reviews without stars
  createdAt: string;
  reportedByMe: boolean; // #190: I've reported it (false in the feed)
}

// Discover > Reviews (#194, GET api/reviews): other readers' reviews of books I can get.
// bookId is always set: the reviewed copy if I can get it, else another copy I can get.
export interface FeedReview extends UserPageReview {
  bookId: number;
  userId: string;
  userName: string;
  profilePictureUrl: string | null;
}

// Reported reviews (#190, GET api/admin/reported-reviews, admins only): the review as the feed
// shows it (bookId null when no copy of the work is left), and its open reports, oldest first
export interface ReportedReview {
  review: Omit<FeedReview, 'bookId'> & { bookId: number | null };
  reportCount: number;
  reports: ReviewReport[];
}

export interface ReviewReport {
  id: number;
  reason: ReviewReportReason;
  details: string | null;
  reporterId: string;
  reporterUserName: string;
  createdAt: string;
}

export type ReviewFeedSort = 'rating' | 'newest' | 'reviews';

// Left out = the server's default: everyone, full reviews only, read books hidden, Top rated
export interface ReviewFeedQuery {
  q?: string;
  rating?: number; // whole stars, 1–5: N or more (5 means 5 only)
  genre?: GenreEnums;
  from?: 'friends';
  includeRatingsOnly?: boolean;
  includeRead?: boolean;
  sort?: ReviewFeedSort;
  page?: number;
  pageSize?: number; // 1–50, default 10
}

// anyBooksToGet false: nothing I can get at all, so the feed can never fill
export interface ReviewFeed extends PagedResult<FeedReview> {
  anyBooksToGet: boolean;
}

// Writing a review (POST api/books/{bookId}/reviews, PUT api/reviews/{id}): stars required
export interface ReviewRequest {
  rating: number;
  reviewHeader?: string | null;
  reviewText?: string | null;
}

// The API wraps every result like this
export interface ApiResponse<T> {
  isSuccess: boolean;
  statusCode: number;
  result: T;
  errorMessages: string[];
}

// One page of results plus the total, for "1–10 of 42" and the page buttons
export interface PagedResult<T> {
  items: T[];
  totalCount: number;
  page: number;
  pageSize: number;
}

// A row in the admin catalogue (GET /api/Book/catalogue). Admin-only: includes borrower names.
export interface AdminBook {
  bookId: number;
  title: string;
  author: string;
  coverImagePath?: string | null;
  genres: GenreEnums[];
  language: LanguageEnums;
  bookType: BookTypeEnums;
  publicationYear: number;
  hasEpub: boolean;
  bookStatus: BookStatusEnum;
  isOverdue: boolean;
  borrowerName?: string | null;
  dueDate?: string | null;
  nextInLineName?: string | null;
  expectedDate?: string | null; // when the book is expected to reach them (an estimate, not a hold)
  adminStatus?: BookStatusEnum | null; // Removed or null (#134); a book can be Lost and Removed at once
  adminStatusNotes?: string | null;
  ownerId?: string | null; // null = the shared library
  ownerName?: string | null; // the owner's username
}

// Must match the backend's CatalogueSort names. The API matches names in any case.
export type CatalogueSort = 'titleAsc' | 'titleDesc' | 'authorAsc' | 'yearDesc' | 'yearAsc';

// The statuses Manage books filters by: BookStatusEnum names. Available is for
// physical books, Ready / NoFile for e-books. Sent as names, so the URL stays readable.
export type CatalogueStatus = 'available' | 'checkedOut' | 'overdue' | 'ready' | 'noFile' | 'lost' | 'removed';

export interface CatalogueQuery {
  q?: string;
  genre?: GenreEnums;
  bookType?: BookTypeEnums;
  status?: CatalogueStatus;
  sort?: CatalogueSort;
  page?: number;
  pageSize?: number;
  ownerId?: string; // only this user's own books (#63)
}
// User interfaces
export interface UserDto {
    userId: string;
    userName: string;
    firstName: string;
    lastName: string;
    email: string;
    password: string;
    bio: string;
    role: string; // 'User', 'Admin', 'SuperAdmin'
    createdAt: string; // when the account was made (#127)
    profilePictureUrl?: string;
    checkedOutBooks: CheckedOutItem[];
    reservedBooks: ReservationItem[];
    readList: FavoriteItem[];
    adminRole?: boolean;
    isSuperAdmin: boolean;
}

// The user details page (#63): GET api/User/{userId}, as the API sends it. Dates are
// API strings ("2026-11-21T00:00:00"); the reading list is private and comes back empty.
export interface UserLoan {
  id: number;
  bookId: number;
  book: SlimBookDto;
  checkOutDate: string;
  returnDate: string; // the due date
  ownerUserName?: string | null; // null: a shared-library book
  reportedReturnedDate?: string | null; // the borrower says it's back
  requestedDueDate?: string | null; // an extension the borrower asked for
}

export interface UserReservation {
  id: number;
  bookId: number;
  book: SlimBookDto;
  reservationDate: string;
  availabilityDate?: string | null;
  ownerUserName?: string | null;
  queuePosition: number;
  expectedBackDate?: string | null;
}

export interface AdminUserDetails {
  userId: string;
  userName: string;
  firstName: string;
  lastName: string;
  email: string;
  role: string;
  bio?: string | null;
  profilePictureUrl?: string | null;
  checkedOutBooks: UserLoan[];
  reservedBooks: UserReservation[];
}

/** The type filter of a user's timeline: GET api/User/history/{userId}?type= (#50) */
export type UserActivityType = 'loans' | 'reservations' | 'requests' | 'other';

/** One row in a user's timeline: something they did, or a borrow request they sent */
export interface UserActivityItem {
  type: UserActivityType;
  timestamp: string | null;
  bookId: number;
  bookTitle: string;
  status: string; // a book status (CheckedOut …) or, on a request row, its status (Requested, Declined …)
  notes?: string | null;
  requestId?: number | null; // request rows only, for admin-cancel
}

/** A user's review with its rating: GET api/User/{userId}/reviews (#50) */
export interface UserReview {
  id: number;
  bookId: number | null; // null once the copy is deleted (#187: the review stays with the work)
  book: SlimBookDto | null;
  reviewHeader?: string | null;
  reviewText?: string | null;
  rating: number | null; // half stars, 1–10; null on old reviews without stars
  createdAt: string;
}

export interface UpdateUserDto{
  firstName?: string;
  lastName?: string;
  email?: string;
  password?: string;
  profilePictureUrl?: string;
  bio?: string;
}
export interface CreateUserDto {
  userName: string;
  firstName: string;
  lastName: string;
  email: string;
  password: string;
}
/** A SuperAdmin creating an admin (#127): the API's CreateAdminUserDto */
export interface CreateAdminUserDto extends CreateUserDto {
  role: string;
}
export interface ILoggedInUser {
  id?: string;
  userId: string;
  userName: string;
  firstName: string;
  lastName: string;
  email: string;
  password: string;

  profilePictureUrl?: string;
  bio: string;
  role: string; // 'User', 'Admin', 'SuperAdmin'
  readList: FavoriteItem[];
  checkedOutBooks: CheckedOutItem[];
  reservedBooks: ReservationItem[];
  adminRole?: boolean;
  isSuperAdmin: boolean;
}

export interface NotificationItem {
  id: number;
  userId: string;
  message: string;
  isRead: boolean;
  createdAt: string;
  type: NotificationType;
  bookId: number | null; // null when the notification has no book, or the book is gone
  relatedUserName: string | null; // #144: the person it's about (friend requests); "Deleted user" once deleted
  bookTitle: string | null; // #189: the book's title as it is now, null with bookId
  reviewId: number | null; // #189: the review it's about, for the book's popup
}

// #189: a notification type the user can turn on and off in Settings
export interface NotificationSetting {
  type: NotificationType;
  enabled: boolean;
}

//Joint interfaces
export interface StatusHistoryItem {
  statusHistoryItemId: string;
  bookId: string;
  userId?: string;
  bookStatus: BookStatusEnum;
  timestamp?: Date;
  notes?: string;
}

export interface ReservationItem {
  id: string;
  userId: string;
  bookId: string;
  reservationDate: Date;
  availabilityDate?: Date;
  bookIsAvailableEmailSent?: Date;
}

export interface CheckedOutItem {
  id: string;
  userId: string;
  bookId: string;
  checkOutDate: Date;
  reminderEmailSent?: Date;
}

export interface FavoriteItem {
  userId: string;
  bookId: number;
  book: SlimBookDto;
  createdAt: string; // ISO string (DateTime in C#)
  readingState: ReadingStateEnum; // my own state (#137)
  readingFraction: number | null; // 0–1; null = no place saved (#179)
  lastReadAt: string | null; // when I last read or changed my state; null = never (#64)
}

export interface INavlink {
  name: string;
  route: string;
}

// Friends (#84). Seen from the logged-in user's side: "friend" is the other person.
export interface FriendshipItem {
  id: number;
  friendUserId: string;
  friendUserName: string;
  friendProfilePictureUrl: string | null; // null = show the default picture
  status: FriendshipStatus;
  sentByMe: boolean;
  requestedAt: string;
  acceptedAt: string | null; // "Friends since"; null until accepted
  iSharePhysicalLibrary: boolean;
  iShareEbooks: boolean;
  friendSharesPhysicalLibrary: boolean;
  friendSharesEbooks: boolean;
}

export interface FriendsOverview {
  friends: FriendshipItem[];
  sent: FriendshipItem[];     // requests I sent, waiting for an answer
  received: FriendshipItem[]; // requests to me I haven't answered
  physicalLibraryUsed: number;
  physicalLibraryLimit: number;
  ebooksUsed: number;
  ebooksLimit: number;
}

export interface UserSearchResult {
  userId: string;
  userName: string;
}

// A member's page at /users/:userName (#144), from my side. The server leaves out what I may
// not see: friend is null unless we're friends, and the email is never there.
export interface UserPage {
  userName: string;
  profilePictureUrl: string | null; // null = show the default picture
  bio: string | null;
  isMe: boolean;                    // my own page: what others see, so no name
  friendshipId: number | null;      // the request or friendship to act on
  status: FriendshipStatus | null;  // null = none (also after a decline)
  sentByMe: boolean;                // a pending request I sent
  physicalBookCount: number;        // #176: their own non-digital books still there, for everyone
  ebookCount: number;               // #176: their own e-books and audiobooks still there, for everyone
  friend: UserPageFriend | null;
}

export interface UserPageFriend {
  firstName: string;
  lastName: string;
  friendsSince: string | null;
  iSharePhysicalLibrary: boolean;
  iShareEbooks: boolean;
  friendSharesPhysicalLibrary: boolean;
  friendSharesEbooks: boolean;
}
