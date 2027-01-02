// The Library page's logic (#162), kept free of Angular (apart from the ParamMap type) as on
// My books, the Reading list, Loans and Requests: the filters' choices, reading the URL, which
// books match them, the sorts and the shelves.
// The page keeps the chosen filters itself (some in the URL, some only on the page).
import { ParamMap, convertToParamMap } from '@angular/router';
import { FriendshipItem, ILoggedInUser, LibraryBook } from '../Models/interfaces';
import { isBookmarked } from './bookmark';
import { BookStatusEnum, BookTypeEnums, genreNames, GenreEnums, isAvailable, isCheckedOut, isPhysical } from './Enums/enum';
import { matchesText, readChoice, readNumber } from './list-query';
import { toMoment } from './loan-dates';
import { DEFAULT_PROFILE_PICTURE } from './profile-pictures';
import { toStars } from './ratings';
import { READING_FILTERS, READING_FILTER_STATES, ReadingFilter } from './reading-state';
import { SORT_AUTHOR, SORT_NEWEST, SORT_OLDEST, SORT_TITLE, byText } from './sort-options';

// ---------- The filters' choices ----------

export type StatusFilter = 'all' | 'available' | 'reserved' | 'checkedOut';

/** Whose books: mine, friends' (shared with me), or the shared library's (no owner) */
export type LibraryFilter = 'all' | 'mine' | 'friends' | 'shared';

export type BookFormatFilter = 'physical' | 'ebook' | 'audiobook' | 'all';

/** My own reading state (#137); only for logged-in readers */
export type LibraryReadingFilter = ReadingFilter | 'all';

/** Newest / oldest = added to the library (2026-12-03: the same words on every list);
 *  publication has its own sort, "Publication year" (the newest published first) */
export type LibrarySort = 'title' | 'author' | 'newest' | 'oldest' | 'year' | 'popular' | 'rating' | 'lowest';

export const LIBRARY_FILTERS: { value: LibraryFilter; label: string }[] = [
  { value: 'all', label: 'All libraries' },
  { value: 'mine', label: 'Mine' },
  { value: 'friends', label: "Friends' books" },
  { value: 'shared', label: 'Shared library' },
];

export const STATUS_FILTERS: { value: StatusFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'available', label: 'Available' },
  { value: 'reserved', label: 'Reserved' },
  { value: 'checkedOut', label: 'Checked out' },
];

export const FORMAT_FILTERS: { value: BookFormatFilter; label: string }[] = [
  { value: 'physical', label: 'Physical book' },
  { value: 'ebook', label: 'E-book' },
  { value: 'audiobook', label: 'Audiobook' },
];

export const RATING_FILTERS = [0, 3, 4, 5];

export const LIBRARY_SORT_OPTIONS: { value: LibrarySort; label: string }[] = [
  SORT_TITLE,
  SORT_AUTHOR,
  SORT_NEWEST,
  SORT_OLDEST,
  { value: 'year', label: 'Publication year' },
  { value: 'popular', label: 'Most rated' },
  { value: 'rating', label: 'Highest rated' },
  { value: 'lowest', label: 'Lowest rated' },
];

// ---------- Which books match ----------

/** What the reader has chosen; owner = one friend's user name, only with Friends' books */
export interface LibraryFilters {
  q: string;
  genre: GenreEnums;
  status: StatusFilter;
  library: LibraryFilter;
  owner: string;
  format: BookFormatFilter;
  minimumRating: number;
  reading: LibraryReadingFilter;
}

// ---------- The URL ----------

/** The filters kept in the URL */
export interface LibraryUrl {
  genre: GenreEnums;
  q: string;
  showAll: boolean;
  library: LibraryFilter;
  owner: string;
  format: BookFormatFilter;
  minimumRating: number;
  status: StatusFilter;
  reading: LibraryReadingFilter;
  sort: LibrarySort;
}

/** Genre by name, search and "See all" (/library?genre=Fantasy&q=dune&view=all), so the topbar
 *  search and links can point straight at a filtered view; whose books (?library=mine|friends|shared,
 *  ?owner=<user name>), so a reload or a link (Friends' Browse) keeps them. An owner means Friends' books.
 *  Format, rating, availability, my reading state (#137) and sort
 *  (?format=ebook&rating=4&status=available&reading=read&sort=year; ?status= is availability, so
 *  reading has its own word); a missing or unknown value gives the default (any, title). */
export function readLibraryUrl(p: ParamMap): LibraryUrl {
  const owner = p.get('owner')?.trim() ?? '';
  const rating = readNumber(p, 'rating') ?? 0;
  return {
    genre: GenreEnums[p.get('genre') as keyof typeof GenreEnums] ?? GenreEnums.All,
    q: p.get('q') ?? '',
    showAll: p.get('view') === 'all',
    library: owner ? 'friends' : readChoice(p, 'library', ['mine', 'friends', 'shared'], 'all'),
    owner,
    format: readChoice(p, 'format', FORMAT_FILTERS.map((f) => f.value), 'all'),
    minimumRating: RATING_FILTERS.includes(rating) ? rating : 0,
    status: readChoice(p, 'status', STATUS_FILTERS.map((f) => f.value), 'all'),
    reading: readChoice<LibraryReadingFilter>(p, 'reading', READING_FILTERS, 'all'),
    sort: readChoice(p, 'sort', LIBRARY_SORT_OPTIONS.map((s) => s.value), 'title'),
  };
}

/** A link into the Library with only these filters (#64: Home's genre cards, Top rated,
 *  View all): the query params as the Library writes them */
export function libraryLinkParams(patch: Partial<LibraryUrl>): Record<string, string | number | null> {
  return libraryQueryParams({ ...readLibraryUrl(convertToParamMap({})), ...patch });
}

/** The other way round: the filters as query params, with defaults left out (null), so
 *  readLibraryUrl reads them back. Used by the Library page and the shell's filter panel (#45). */
export function libraryQueryParams(f: LibraryUrl): Record<string, string | number | null> {
  return {
    genre: f.genre === GenreEnums.All ? null : GenreEnums[f.genre],
    q: f.q.trim() || null,
    view: f.showAll ? 'all' : null,
    library: f.library === 'all' ? null : f.library,
    owner: f.owner || null,
    format: f.format === 'all' ? null : f.format,
    rating: f.minimumRating || null,
    status: f.status === 'all' ? null : f.status,
    reading: f.reading === 'all' ? null : f.reading,
    sort: f.sort === 'title' ? null : f.sort,
  };
}

export function matchesStatus(book: LibraryBook, status: StatusFilter): boolean {
  switch (status) {
    case 'available':
      return isAvailable(book.bookStatus);
    case 'reserved':
      return book.bookStatus === BookStatusEnum.Reserved;
    case 'checkedOut':
      return isCheckedOut(book.bookStatus);
    default:
      return true;
  }
}

export function matchesLibrary(book: LibraryBook, library: LibraryFilter, owner: string): boolean {
  if (owner && (book.isMine || book.ownerName !== owner)) return false;
  switch (library) {
    case 'mine':
      return book.isMine;
    case 'friends':
      return !book.isMine && !!book.ownerName;
    case 'shared':
      return !book.isMine && !book.ownerName;
    default:
      return true;
  }
}

export function matchesFormat(book: LibraryBook, format: BookFormatFilter): boolean {
  switch (format) {
    case 'physical':
      return isPhysical(book.bookType);
    case 'ebook':
      return book.bookType === BookTypeEnums.EBook;
    case 'audiobook':
      return book.bookType === BookTypeEnums.Audiobook;
    default:
      return true;
  }
}

// The filter is in stars; averageRating is in half stars (#187)
const matchesMinimumRating = (book: LibraryBook, minimumRating: number) =>
  !minimumRating || toStars(book.averageRating ?? 0) >= minimumRating;

// ---------- Sorting ----------

export const byRecentlyAdded = (a: LibraryBook, b: LibraryBook) =>
  (Date.parse(b.dateAdded) || 0) - (Date.parse(a.dateAdded) || 0);
const byPublicationYear = (a: LibraryBook, b: LibraryBook) =>
  (Number(b.publicationYear) || 0) - (Number(a.publicationYear) || 0);
export const byMostRated = (a: LibraryBook, b: LibraryBook) => b.ratingCount - a.ratingCount;
/** Highest average first, then the most ratings; books without ratings last (#187) */
export const byHighestRated = (a: LibraryBook, b: LibraryBook) =>
  (b.averageRating ?? 0) - (a.averageRating ?? 0) || byMostRated(a, b);
/** Lowest average first, then the most ratings; books without ratings still last */
export const byLowestRated = (a: LibraryBook, b: LibraryBook) =>
  (a.averageRating ?? Infinity) - (b.averageRating ?? Infinity) || byMostRated(a, b);

function compareBy(sort: LibrarySort): (a: LibraryBook, b: LibraryBook) => number {
  switch (sort) {
    case 'author':
      return (a, b) => byText(a.author ?? '', b.author ?? '');
    case 'newest':
      return byRecentlyAdded;
    case 'oldest':
      return (a, b) => byRecentlyAdded(b, a);
    case 'year':
      return byPublicationYear;
    case 'popular':
      return byMostRated;
    case 'rating':
      return byHighestRated;
    case 'lowest':
      return byLowestRated;
    default:
      return (a, b) => byText(a.title ?? '', b.title ?? '');
  }
}

/** Books in one of the Library's sorts (Discover > Reader favorites) */
export const sortLibraryBooks = (books: LibraryBook[], sort: LibrarySort) => [...books].sort(compareBy(sort));

/** My reading state. To read is a book I haven't started that is on my reading list: every
 *  book I haven't started is NotStarted, so the state alone would match nearly all of them */
function matchesReading(book: LibraryBook, reading: LibraryReadingFilter, user: ILoggedInUser | null): boolean {
  if (reading === 'all') return true;
  if (book.readingState !== READING_FILTER_STATES[reading]) return false;
  return reading !== 'to-read' || isBookmarked(book, user);
}

/** The Library's filters (not its search): genre, availability, whose books, format, rating and
 *  my reading state (for that, whose reading list: the logged-in reader). Also Discover's pages
 *  of books, which search and sort in their own way */
export function matchesLibraryFilters(book: LibraryBook, f: Omit<LibraryFilters, 'q'>, user: ILoggedInUser | null): boolean {
  return (
    (f.genre === GenreEnums.All || book.genres.includes(f.genre)) &&
    matchesStatus(book, f.status) &&
    matchesLibrary(book, f.library, f.owner) &&
    matchesFormat(book, f.format) &&
    matchesMinimumRating(book, f.minimumRating) &&
    matchesReading(book, f.reading, user)
  );
}

/** Search (title, author, genre), the filters, then sorted */
export function shownLibraryBooks(books: LibraryBook[], f: LibraryFilters, sort: LibrarySort, user: ILoggedInUser | null = null): LibraryBook[] {
  return books
    .filter((book) => matchesLibraryFilters(book, f, user) && matchesText(f.q, book.title, book.author, ...genreNames(book.genres)))
    .sort(compareBy(sort));
}

// ---------- The browse view's shelves, and the friends to choose from ----------

/** The topbar search's dropdown (#45): the first few books the Library would show for this
 *  search (no other filters, Title order), so "Show all" continues the same list; none for
 *  an empty search */
export function searchSuggestions(books: LibraryBook[], q: string, count = 3): LibraryBook[] {
  if (!q.trim()) return [];
  return shownLibraryBooks(books, readLibraryUrl(convertToParamMap({ q })), 'title').slice(0, count);
}

/** The newest books, the twelve newest unless another count is given (Discover > New arrivals: 100) */
export const newArrivals = (books: LibraryBook[], count = 12) => [...books].sort(byRecentlyAdded).slice(0, count);

/** Reader favorites: the highest rated first (#187), as the "Highest rated" sort; twelve unless
 *  another count is given (Discover > Reader favorites: 100) */
export const highestRated = (books: LibraryBook[], count = 12) => [...books].sort(byHighestRated).slice(0, count);

/** When a book came to the library, under it on the New arrivals shelf, in calendar days of
 *  local time: "Today", "Yesterday", "3 days ago" up to 6 days, "1 week ago" to "4 weeks ago",
 *  then whole calendar months, "1 month ago" to "11 months ago", then years, "1 year ago" */
export function addedLabel(dateAdded: string | null | undefined, now = new Date()): string {
  if (!dateAdded) return '';
  const added = toMoment(dateAdded);
  if (Number.isNaN(added.getTime())) return '';
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  // Rounded, as a day is 23 or 25 hours when the clocks change
  const days = Math.round((day(now) - day(added)) / 86_400_000);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days} days ago`;
  const weeks = Math.floor(days / 7);
  if (weeks === 1) return '1 week ago';
  // Whole months: 15 Nov to 14 Dec is still 0, so those days stay "4 weeks ago"
  const months =
    (now.getFullYear() - added.getFullYear()) * 12 + now.getMonth() - added.getMonth() - (now.getDate() < added.getDate() ? 1 : 0);
  if (months < 1) return `${weeks} weeks ago`;
  if (months < 12) return months === 1 ? '1 month ago' : `${months} months ago`;
  const years = Math.floor(months / 12);
  return years === 1 ? '1 year ago' : `${years} years ago`;
}

/** The friends who share their books or e-books with me (from GET api/friends), A → Z, with
 *  their picture: the filter panel's friend picker, on any page (#45) */
export function libraryFriends(friends: FriendshipItem[]): { name: string; picture: string }[] {
  return friends
    .filter((f) => f.friendSharesPhysicalLibrary || f.friendSharesEbooks)
    .map((f) => ({ name: f.friendUserName, picture: f.friendProfilePictureUrl || DEFAULT_PROFILE_PICTURE }))
    .sort((a, b) => byText(a.name, b.name));
}
