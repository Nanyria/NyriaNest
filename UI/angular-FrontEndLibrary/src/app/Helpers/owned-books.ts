// My owned books' logic (#85 10c, #162), kept free of Angular as on Loans, Requests and the
// Reading list: a book's state, the counters, the URL query, the filters' options,
// filtering and sorting.
import { ParamMap } from '@angular/router';
import { MyBook } from '../Models/interfaces';
import { BookStatusEnum, BookTypeEnums, GenreDisplayNames, GenreEnums } from './Enums/enum';
import { BOOK_SORTS, BookSort, byText, sortBooks } from './sort-options';
import { matchesText, readChoice, readNumber } from './list-query';
import { READING_FILTERS, READING_FILTER_STATES, ReadingFilter } from './reading-state';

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

/** An e-book has no shelf (#87): it's never at home or lent out, only possibly taken down */
export function hasShelfStatus(b: MyBook, status: ShelfStatus): boolean {
  return shelfStatus(b) === status && (status === 'down' || !isEbook(b));
}

// ---------- Format (#87): the first counters split the shelf into physical books and e-books ----------

/** ?format= on My owned books: physical = paperbacks and hardcovers */
export type ShelfFormat = 'physical' | 'ebook';

export const isEbook = (b: MyBook): boolean => b.bookType === BookTypeEnums.EBook;

export const SHELF_FORMAT_LABELS: Record<ShelfFormat, string> = {
  physical: 'Physical books',
  ebook: 'E-books',
};

/** The counters above the list. At home, Lent out and Returns are about physical books only.
 *  A book an admin took down counts as owned and in its format, but neither at home nor lent out. */
export function shelfCounts(books: MyBook[]) {
  const physical = books.filter((b) => !isEbook(b));
  const lent = physical.filter(isLentOut).length;
  const withdrawn = physical.filter((b) => isWithdrawn(b) && !isLentOut(b)).length;
  return {
    total: books.length,
    physical: physical.length,
    ebooks: books.length - physical.length,
    onShelf: physical.length - lent - withdrawn,
    lent,
    returns: physical.filter(isReturnToConfirm).length,
  };
}

/** Only what the shelf actually has, so a filter is never a list of empty choices */
export function shelfFilterOptions(books: MyBook[]) {
  const present = <T,>(values: T[]) => [...new Set(values)];
  return {
    genres: present(books.flatMap((b) => b.genres)).sort((a, b) => byText(GenreDisplayNames[a], GenreDisplayNames[b])),
    formats: present(books.map((b) => b.bookType)).sort((a, b) => a - b),
    statuses: (Object.keys(SHELF_STATUS_LABELS) as ShelfStatus[]).filter((st) => books.some((b) => hasShelfStatus(b, st))),
    readings: READING_FILTERS.filter((r) => books.some((b) => b.readingState === READING_FILTER_STATES[r])),
  };
}

// ---------- The query, in the URL ----------

/** The shared sort words; newest / oldest = added */
export type ShelfSort = BookSort;

/** What the Returns counter shows (#85 10h): lent books whose borrower says they're back.
 *  Not a filter-bar filter (the counter is the switch, as on Loans), so the bar's Clear all
 *  leaves it. Friends' requests moved to the Requests page (#153): ?show=requests redirects. */
export type ShelfShow = 'returns';

export interface ShelfQuery {
  q?: string;
  genre?: GenreEnums;
  bookType?: BookTypeEnums;
  format?: ShelfFormat; // the format counters (#87); the bar's Format filter (bookType) narrows further
  status?: ShelfStatus;
  reading?: ReadingFilter; // my own reading state (#137)
  show?: ShelfShow;
  sort: ShelfSort;
  page: number;
}

/** The URL query string holds the filters (written by the filter bar), so refresh and the
 *  Back button keep them. They filter the loaded list instead of calling the API: a shelf
 *  is small, so every own book is loaded at once. */
export function readShelfQuery(p: ParamMap): ShelfQuery {
  return {
    q: p.get('q') ?? undefined,
    genre: readNumber(p, 'genre'),
    bookType: readNumber(p, 'bookType'),
    format: readChoice(p, 'format', ['physical', 'ebook']),
    status: readChoice(p, 'status', ['shelf', 'lent', 'down']),
    reading: readChoice(p, 'reading', READING_FILTERS),
    show: readChoice(p, 'show', ['returns']),
    sort: readChoice(p, 'sort', BOOK_SORTS, 'newest'),
    page: Math.max(1, Math.floor(readNumber(p, 'page') ?? 1) || 1),
  };
}

/** Search (title, author), the filters and the counters, then sorted (the list comes newest first) */
export function shownShelfBooks(books: MyBook[], q: ShelfQuery): MyBook[] {
  const rows = books.filter(
    (b) =>
      matchesText(q.q, b.title, b.author) &&
      (q.genre === undefined || b.genres.includes(q.genre)) &&
      (q.bookType === undefined || b.bookType === q.bookType) &&
      (q.format === undefined || (q.format === 'ebook') === isEbook(b)) &&
      (q.status === undefined || hasShelfStatus(b, q.status)) &&
      (q.reading === undefined || b.readingState === READING_FILTER_STATES[q.reading]) &&
      (q.show !== 'returns' || isReturnToConfirm(b)),
  );
  return sortBooks(rows, q.sort);
}
