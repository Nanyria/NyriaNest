// The Reading list page's logic (#85 10g), kept free of Angular as on Loans and Requests:
// which books are on the list, the lending status of each, the URL query, the filters'
// options, filtering and sorting.
import { ParamMap } from '@angular/router';
import { FavoriteItem, LibraryBook } from '../Models/interfaces';
import { BookTypeEnums, GenreEnums, isAvailable, isCheckedOut, isPhysical } from './Enums/enum';
import { SHARED_LIBRARY_OWNER } from './my-loans';
import {
  BOOK_SORTS,
  BookSort,
  SORT_AUTHOR,
  SORT_NEWEST,
  SORT_OLDEST,
  SORT_RECENTLY_READ,
  SORT_TITLE,
  byText,
  sortBooks,
} from './sort-options';
import { matchesText, readChoice, readNumber } from './list-query';
import { READING_FILTERS, READING_FILTER_STATES, ReadingFilter } from './reading-state';

/** A book on the list: the Library's book (owner, status, my requests), when I bookmarked it
 *  and when I last read it (#64; null = never) */
export type ReadingListBook = LibraryBook & { addedToListAt: string; lastReadAt: string | null };

/**
 * The bookmarked books, from the Library's list (only books I can still see: a friend who
 * stops sharing takes theirs off quietly), newest bookmark first. ISO dates sort as text.
 */
export function readingListBooks(books: LibraryBook[], readList: FavoriteItem[]): ReadingListBook[] {
  const entries = new Map(readList.map((f) => [+f.bookId, f]));
  return books
    .filter((b) => entries.has(+b.bookId))
    .map((b) => {
      const entry = entries.get(+b.bookId)!;
      return { ...b, addedToListAt: entry.createdAt, lastReadAt: entry.lastReadAt ?? null };
    })
    .sort((a, b) => b.addedToListAt.localeCompare(a.addedToListAt) || +b.bookId - +a.bookId);
}

// ---------- Lending status: only a friend's physical book has one ----------

/** Ready to borrow = a friend's free physical book I haven't asked for */
export type LendingStatus = 'ready' | 'requested' | 'lent' | 'have';

export const LENDING_LABELS: Record<LendingStatus, string> = {
  ready: 'Ready to borrow',
  requested: 'Requested',
  lent: 'Lent out',
  have: 'You have it',
};

/** null for my own books, e-books and anything that can't be asked for (Lost, Removed) */
export function lendingStatus(b: LibraryBook): LendingStatus | null {
  if (b.isMine || !b.ownerName || !isPhysical(b.bookType)) return null;
  if (b.isCheckedOutByMe) return 'have';
  if (b.myRequestId != null || b.isReservedByMe) return 'requested';
  if (isCheckedOut(b.bookStatus)) return 'lent';
  if (isAvailable(b.bookStatus)) return 'ready';
  return null;
}

// ---------- Owner: a friend, Mine or the shared library ----------

export const MINE = 'Mine';

/** The Owner filter's value: Mine, the friend's user name, or Shared library (a space, so never
 *  a user name). A friend whose user name is "Mine" would share Mine's choice (unlikely; accepted). */
export function ownerKey(b: LibraryBook): string {
  if (b.isMine) return MINE;
  return b.ownerName ?? SHARED_LIBRARY_OWNER;
}

/** Only the owners on the list: Mine, friends A → Z, then Shared library */
export function ownerOptions(books: LibraryBook[]): { value: string; label: string }[] {
  const options: { value: string; label: string }[] = [];
  if (books.some((b) => b.isMine)) options.push({ value: MINE, label: MINE });
  const friends = [...new Set(books.filter((b) => !b.isMine && b.ownerName).map((b) => b.ownerName!))].sort(byText);
  options.push(...friends.map((n) => ({ value: n, label: n })));
  if (books.some((b) => !b.isMine && !b.ownerName)) options.push({ value: SHARED_LIBRARY_OWNER, label: SHARED_LIBRARY_OWNER });
  return options;
}

/** Only the lending statuses on the list, in a fixed order */
export function lendingOptions(books: LibraryBook[]): { value: string; label: string }[] {
  const present = new Set(books.map(lendingStatus));
  return (Object.keys(LENDING_LABELS) as LendingStatus[])
    .filter((s) => present.has(s))
    .map((s) => ({ value: s, label: LENDING_LABELS[s] }));
}

// ---------- My reading state (#67): the cards ----------

/** How many books on the list are To read, Reading and Read (my own state) */
export function readingCounts(books: LibraryBook[]): Record<ReadingFilter, number> {
  const counts = { 'to-read': 0, reading: 0, read: 0 } as Record<ReadingFilter, number>;
  for (const r of READING_FILTERS) counts[r] = books.filter((b) => b.readingState === READING_FILTER_STATES[r]).length;
  return counts;
}

// ---------- The query, in the URL ----------

/** The shared sort words (newest / oldest = when I bookmarked it), and Recently read (#64) */
export type ReadingListSort = BookSort | typeof SORT_RECENTLY_READ.value;
const READING_LIST_SORTS: readonly ReadingListSort[] = [...BOOK_SORTS, SORT_RECENTLY_READ.value];
export const READING_LIST_SORT_OPTIONS = [SORT_NEWEST, SORT_OLDEST, SORT_TITLE, SORT_AUTHOR, SORT_RECENTLY_READ];

/** The sort when ?sort= is missing: Recently read under the "Reading" card, else newest bookmark */
export const defaultReadingListSort = (reading?: ReadingFilter): ReadingListSort =>
  reading === 'reading' ? SORT_RECENTLY_READ.value : SORT_NEWEST.value;

export interface ReadingListQuery {
  q?: string;
  genre?: GenreEnums;
  bookType?: BookTypeEnums;
  owner?: string;
  status?: LendingStatus;
  reading?: ReadingFilter; // my own reading state (#67)
  sort: ReadingListSort;
}

export function readReadingListQuery(p: ParamMap): ReadingListQuery {
  const reading = readChoice(p, 'reading', READING_FILTERS);
  return {
    q: p.get('q') ?? undefined,
    genre: readNumber(p, 'genre'),
    bookType: readNumber(p, 'bookType'),
    owner: p.get('owner') ?? undefined,
    status: readChoice(p, 'status', Object.keys(LENDING_LABELS) as LendingStatus[]),
    reading,
    sort: readChoice(p, 'sort', READING_LIST_SORTS, defaultReadingListSort(reading)),
  };
}

/** Recently read (#64): the latest read first; books I've never read last, newest bookmark first */
export function byRecentlyRead(rows: ReadingListBook[]): ReadingListBook[] {
  const time = (b: ReadingListBook) => (b.lastReadAt ? Date.parse(b.lastReadAt) : -Infinity);
  return [...rows].sort((a, b) => time(b) - time(a) || b.addedToListAt.localeCompare(a.addedToListAt));
}

/** Search (title, author, owner), the filters, then sorted (the list comes newest bookmark first) */
export function shownReadingList(books: ReadingListBook[], q: ReadingListQuery): ReadingListBook[] {
  const rows = books.filter(
    (b) =>
      matchesText(q.q, b.title, b.author, ownerKey(b)) &&
      (q.genre === undefined || b.genres.includes(q.genre)) &&
      (q.bookType === undefined || b.bookType === q.bookType) &&
      (q.owner === undefined || ownerKey(b) === q.owner) &&
      (q.status === undefined || lendingStatus(b) === q.status) &&
      (q.reading === undefined || b.readingState === READING_FILTER_STATES[q.reading]),
  );
  return q.sort === SORT_RECENTLY_READ.value ? byRecentlyRead(rows) : sortBooks(rows, q.sort);
}
