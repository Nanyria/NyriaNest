// My owned books' logic (#85 10c, #162), kept free of Angular as on Loans, Requests and the
// Reading list: a book's state, the counters, the URL query, the filters' options,
// filtering and sorting.
import { ParamMap } from '@angular/router';
import { MyBook } from '../Models/interfaces';
import { BookStatusEnum, BookTypeEnums, GenreDisplayNames, GenreEnums } from './Enums/enum';
import { byText, sortBooks } from './sort-options';

/** One of my books is lent out (to a friend or someone by name) */
export const isLentOut = (b: MyBook): boolean => !!b.lentTo;

/** Lent out, and the borrower says it's back: waiting for me to confirm (#85) */
export const isReturnToConfirm = (b: MyBook): boolean => isLentOut(b) && !!b.reportedReturnedDate;

/** Lent to a friend, who requests an extension: waiting for me to approve or decline (#149) */
export const isExtensionToAnswer = (b: MyBook): boolean => isLentOut(b) && !!b.requestedDueDate;

/** Taken down by an admin, or lost */
export const isWithdrawn = (b: MyBook): boolean => b.adminStatus !== null || b.bookStatus === BookStatusEnum.Lost;

/** A book just added lands at the top. ISO dates sort correctly as text. */
export const newestFirst = (books: MyBook[]): MyBook[] =>
  [...books].sort((a, b) => b.dateAdded.localeCompare(a.dateAdded) || b.bookId - a.bookId);

// ---------- Where a book is (#85 10c) ----------

/** A book an admin took down counts as taken down even if lent */
export type ShelfStatus = 'shelf' | 'lent' | 'down';

export const SHELF_STATUS_LABELS: Record<ShelfStatus, string> = {
  shelf: 'At home',
  lent: 'Lent out',
  down: 'Taken down by an admin',
};

export function shelfStatus(b: MyBook): ShelfStatus {
  if (isWithdrawn(b)) return 'down';
  return isLentOut(b) ? 'lent' : 'shelf';
}

/** The counters above the list. A book an admin took down counts as owned, but neither
 *  at home nor lent out. */
export function shelfCounts(books: MyBook[]) {
  const lent = books.filter(isLentOut).length;
  const withdrawn = books.filter((b) => isWithdrawn(b) && !isLentOut(b)).length;
  return {
    total: books.length,
    onShelf: books.length - lent - withdrawn,
    lent,
    returns: books.filter(isReturnToConfirm).length,
  };
}

/** Only what the shelf actually has, so a filter is never a list of empty choices */
export function shelfFilterOptions(books: MyBook[]) {
  const present = <T,>(values: T[]) => [...new Set(values)];
  return {
    genres: present(books.map((b) => b.genre)).sort((a, b) => byText(GenreDisplayNames[a], GenreDisplayNames[b])),
    formats: present(books.map((b) => b.bookType)).sort((a, b) => a - b),
    statuses: (Object.keys(SHELF_STATUS_LABELS) as ShelfStatus[]).filter((st) => books.some((b) => shelfStatus(b) === st)),
  };
}

// ---------- The query, in the URL ----------

/** The shared sort words; newest / oldest = added */
export type ShelfSort = 'newest' | 'oldest' | 'title' | 'author';

/** What the Returns counter shows (#85 10h): lent books whose borrower says they're back.
 *  Not a filter-bar filter (the counter is the switch, as on Loans), so the bar's Clear all
 *  leaves it. Friends' requests moved to the Requests page (#153): ?show=requests redirects. */
export type ShelfShow = 'returns';

export interface ShelfQuery {
  q?: string;
  genre?: GenreEnums;
  bookType?: BookTypeEnums;
  status?: ShelfStatus;
  show?: ShelfShow;
  sort: ShelfSort;
  page: number;
}

/** The URL query string holds the filters (written by the filter bar), so refresh and the
 *  Back button keep them. They filter the loaded list instead of calling the API: a shelf
 *  is small, so every own book is loaded at once. */
export function readShelfQuery(p: ParamMap): ShelfQuery {
  const num = (k: string) => (p.has(k) ? Number(p.get(k)) : undefined);
  const sort = p.get('sort');
  const status = p.get('status');
  const show = p.get('show');
  return {
    q: p.get('q') ?? undefined,
    genre: num('genre'),
    bookType: num('bookType'),
    status: status === 'shelf' || status === 'lent' || status === 'down' ? status : undefined,
    show: show === 'returns' ? show : undefined,
    sort: sort === 'oldest' || sort === 'title' || sort === 'author' ? sort : 'newest',
    page: Math.max(1, Math.floor(num('page') ?? 1) || 1),
  };
}

/** Search (title, author), the filters and the Returns counter, then sorted (the list comes newest first) */
export function shownShelfBooks(books: MyBook[], q: ShelfQuery): MyBook[] {
  const text = q.q?.trim().toLowerCase();
  const rows = books.filter(
    (b) =>
      (!text || b.title.toLowerCase().includes(text) || b.author.toLowerCase().includes(text)) &&
      (q.genre === undefined || b.genre === q.genre) &&
      (q.bookType === undefined || b.bookType === q.bookType) &&
      (q.status === undefined || shelfStatus(b) === q.status) &&
      (q.show !== 'returns' || isReturnToConfirm(b)),
  );
  return sortBooks(rows, q.sort);
}
