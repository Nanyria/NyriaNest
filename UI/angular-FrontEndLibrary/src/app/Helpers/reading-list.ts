// The Reading list page's logic (#85 10g), kept free of Angular as on Loans and Requests:
// which books are on the list, the lending status of each, the URL query, the filters'
// options, filtering and sorting.
import { ParamMap } from '@angular/router';
import { FavoriteItem, LibraryBook } from '../Models/interfaces';
import { BookStatusEnum, BookTypeEnums, GenreEnums, isPhysical } from './Enums/enum';
import { SHARED_LIBRARY_OWNER } from './my-loans';

/** A book on the list: the Library's book (owner, status, my requests) and when I bookmarked it */
export type ReadingListBook = LibraryBook & { addedToListAt: string };

/**
 * The bookmarked books, from the Library's list (only books I can still see: a friend who
 * stops sharing takes theirs off quietly), newest bookmark first. ISO dates sort as text.
 */
export function readingListBooks(books: LibraryBook[], readList: FavoriteItem[]): ReadingListBook[] {
  const added = new Map(readList.map((f) => [+f.bookId, f.createdAt]));
  return books
    .filter((b) => added.has(+b.bookId))
    .map((b) => ({ ...b, addedToListAt: added.get(+b.bookId)! }))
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
  if (b.bookStatus === BookStatusEnum.CheckedOut || b.bookStatus === BookStatusEnum.Overdue) return 'lent';
  if (b.bookStatus === BookStatusEnum.Available || b.bookStatus === BookStatusEnum.Returned) return 'ready';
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

const byText = (a: string, b: string) => a.localeCompare(b, 'en', { sensitivity: 'base' });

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

// ---------- The query, in the URL ----------

/** The shared sort words; newest / oldest = when I bookmarked it */
export type ReadingListSort = 'newest' | 'oldest' | 'title' | 'author';

export interface ReadingListQuery {
  q?: string;
  genre?: GenreEnums;
  bookType?: BookTypeEnums;
  owner?: string;
  status?: LendingStatus;
  sort: ReadingListSort;
}

export function readReadingListQuery(p: ParamMap): ReadingListQuery {
  const num = (k: string) => (p.has(k) ? Number(p.get(k)) : undefined);
  const sort = p.get('sort');
  const status = p.get('status');
  return {
    q: p.get('q') ?? undefined,
    genre: num('genre'),
    bookType: num('bookType'),
    owner: p.get('owner') ?? undefined,
    status: status && status in LENDING_LABELS ? (status as LendingStatus) : undefined,
    sort: sort === 'oldest' || sort === 'title' || sort === 'author' ? sort : 'newest',
  };
}

/** Search (title, author, owner), the filters, then sorted (the list comes newest bookmark first) */
export function shownReadingList(books: ReadingListBook[], q: ReadingListQuery): ReadingListBook[] {
  const text = q.q?.trim().toLowerCase();
  const rows = books.filter(
    (b) =>
      (!text ||
        b.title.toLowerCase().includes(text) ||
        b.author.toLowerCase().includes(text) ||
        ownerKey(b).toLowerCase().includes(text)) &&
      (q.genre === undefined || b.genre === q.genre) &&
      (q.bookType === undefined || b.bookType === q.bookType) &&
      (q.owner === undefined || ownerKey(b) === q.owner) &&
      (q.status === undefined || lendingStatus(b) === q.status),
  );
  if (q.sort === 'title') return [...rows].sort((a, b) => byText(a.title, b.title));
  if (q.sort === 'author') return [...rows].sort((a, b) => byText(a.author, b.author) || byText(a.title, b.title));
  return q.sort === 'oldest' ? [...rows].reverse() : rows;
}
