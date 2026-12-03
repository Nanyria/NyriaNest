// The Requests page's logic (#85 10a, 10f), kept free of Angular as on Loans (my-loans.ts):
// the rows, the URL query, the Owner and Status filters' options, filtering and sorting.
import { ParamMap } from '@angular/router';
import { BorrowRequest, MyReservation } from '../Models/interfaces';
import { BorrowRequestStatus } from './Enums/enum';
import { SHARED_LIBRARY_OWNER } from './my-loans';

// ---------- Current: open requests and reservations ----------

// One row: an open request (the book was free when I asked) or a reservation (it was
// lent out). To the friend both are "Requested": when the book is free, the owner
// chooses between everyone who asked, so there's no place in line to show.
export interface RequestRow {
  kind: 'request' | 'reservation';
  id: number;            // the request's id, or the reservation's
  bookId: number;
  title: string;
  author: string;
  cover: string | null;
  owner: string | null;  // null for a shared-library book (only reservations)
  waitingSince: string;
  expectedBack: string | null;
}

export const fromRequest = (r: BorrowRequest): RequestRow => ({
  kind: 'request',
  id: r.id,
  bookId: r.bookId,
  title: r.bookTitle,
  author: r.bookAuthor,
  cover: r.coverImagePath,
  owner: r.ownerUserName,
  waitingSince: r.requestedAt,
  expectedBack: null,
});

export const fromReservation = (r: MyReservation): RequestRow => ({
  kind: 'reservation',
  id: r.id,
  bookId: r.bookId,
  title: r.book.title,
  author: r.book.author,
  cover: r.book.coverImagePath,
  owner: r.ownerUserName,
  waitingSince: r.reservationDate,
  expectedBack: r.expectedBackDate,
});

// Longest waiting first, as the owner sees them. ISO dates sort correctly as text.
export const longestWaitingFirst = (rows: RequestRow[]) =>
  [...rows].sort((a, b) => a.waitingSince.localeCompare(b.waitingSince) || a.bookId - b.bookId);

// ---------- History: finished requests (10f) ----------

/** The History Status filter's values, in the URL as ?status= */
export type HistoryStatus = 'lent' | 'declined' | 'expired' | 'withdrawn' | 'cancelled';

const HISTORY_STATUS: Partial<Record<BorrowRequestStatus, HistoryStatus>> = {
  [BorrowRequestStatus.Lent]: 'lent',
  [BorrowRequestStatus.Declined]: 'declined',
  [BorrowRequestStatus.Expired]: 'expired',
  [BorrowRequestStatus.Withdrawn]: 'withdrawn',
  [BorrowRequestStatus.Cancelled]: 'cancelled',
};

/** The tag, its colour and the line under it. Cancelled: an admin, sharing ended or the book
 *  was taken down; the notification said which. Old withdraws were saved as Cancelled too. */
export const HISTORY_TAGS: Record<HistoryStatus, { text: string; cls: string; detail: (owner: string) => string }> = {
  lent: { text: 'Lent to you', cls: 'nn-tag--available', detail: (o) => `${o} lent it to you` },
  declined: { text: 'Declined', cls: 'nn-tag--checked-out', detail: (o) => `${o} said no` },
  expired: { text: 'Expired', cls: 'nn-tag--withdrawn', detail: (o) => `${o} didn't answer in time` },
  withdrawn: { text: 'Withdrawn', cls: 'nn-tag--withdrawn', detail: () => 'you withdrew it' },
  cancelled: { text: 'Cancelled', cls: 'nn-tag--withdrawn', detail: () => 'cancelled for you' },
};

export interface PastRequestRow {
  id: number;
  bookId: number;
  title: string;
  author: string;
  cover: string | null;
  owner: string;
  status: HistoryStatus;
  askedAt: string;
  answeredAt: string;
}

/** The finished requests from GET mine?includeAnswered=true (the open ones are left out) */
export function pastRequests(all: BorrowRequest[]): PastRequestRow[] {
  return all.flatMap((r) => {
    const status = HISTORY_STATUS[r.status];
    if (!status || !r.answeredAt) return [];
    return [{
      id: r.id,
      bookId: r.bookId,
      title: r.bookTitle,
      author: r.bookAuthor,
      cover: r.coverImagePath,
      owner: r.ownerUserName,
      status,
      askedAt: r.requestedAt,
      answeredAt: r.answeredAt,
    }];
  });
}

/** Only the statuses in the list, in a fixed order */
export function historyStatusOptions(rows: PastRequestRow[]): { value: string; label: string }[] {
  const present = new Set(rows.map((r) => r.status));
  return (Object.keys(HISTORY_TAGS) as HistoryStatus[])
    .filter((s) => present.has(s))
    .map((s) => ({ value: s, label: HISTORY_TAGS[s].text }));
}

// ---------- The query: view, search, Owner, Status (History) and sort, in the URL ----------

/** Current = what I'm waiting for (the default); History = the answered ones (10f) */
export type RequestsView = 'current' | 'history';

/** The shared sort words (Helpers/sort-options.ts). Newest / oldest: Current by when I asked
 *  (oldest first = longest waiting), History by when it was answered. */
export type RequestSort = 'newest' | 'oldest' | 'title';

/** Current: oldest first (longest waiting on top). History: newest first (the latest answer). */
export const DEFAULT_REQUEST_SORT: Record<RequestsView, RequestSort> = { current: 'oldest', history: 'newest' };

export interface RequestsQuery {
  view: RequestsView;
  q?: string;
  owner?: string;
  status?: HistoryStatus; // History only
  sort: RequestSort;
}

export function readRequestsQuery(p: ParamMap): RequestsQuery {
  const view: RequestsView = p.get('view') === 'history' ? 'history' : 'current';
  const status = p.get('status') as HistoryStatus | null;
  return {
    view,
    q: p.get('q') ?? undefined,
    owner: p.get('owner') ?? undefined,
    status: view === 'history' && status && status in HISTORY_TAGS ? status : undefined,
    sort: readSort(p.get('sort'), DEFAULT_REQUEST_SORT[view]),
  };
}

function readSort(value: string | null, fallback: RequestSort): RequestSort {
  return value === 'newest' || value === 'oldest' || value === 'title' ? value : fallback;
}

type Owned = { owner: string | null; title: string; author: string };

/** The Owner filter's value: the friend's user name, or "Shared library" (as on Loans) */
const ownerKey = (r: Owned) => r.owner ?? SHARED_LIBRARY_OWNER;

const byText = (a: string, b: string) => a.localeCompare(b, 'en', { sensitivity: 'base' });

/** Only the owners in the list: friends A → Z, then Shared library */
export function requestOwnerOptions(rows: Owned[]): { value: string; label: string }[] {
  const friends = [...new Set(rows.map((r) => r.owner).filter((n): n is string => !!n))].sort(byText);
  const options = friends.map((n) => ({ value: n, label: n }));
  if (rows.some((r) => !r.owner)) options.push({ value: SHARED_LIBRARY_OWNER, label: SHARED_LIBRARY_OWNER });
  return options;
}

/** Search (title, author, owner) and Owner, then sorted. The rows come in their view's default
 *  order (Current oldest first, History newest first), so the other date order is the reverse. */
function shown<T extends Owned>(rows: T[], query: RequestsQuery, keep: (r: T) => boolean = () => true): T[] {
  const text = query.q?.trim().toLowerCase();
  const kept = rows.filter(
    (r) =>
      (!text ||
        r.title.toLowerCase().includes(text) ||
        r.author.toLowerCase().includes(text) ||
        ownerKey(r).toLowerCase().includes(text)) &&
      (query.owner === undefined || ownerKey(r) === query.owner) &&
      keep(r),
  );
  if (query.sort === 'title') return [...kept].sort((a, b) => byText(a.title, b.title));
  return query.sort === DEFAULT_REQUEST_SORT[query.view] ? kept : [...kept].reverse();
}

/** Current's rows (they come longest waiting first) */
export const shownRequests = (rows: RequestRow[], query: RequestsQuery) => shown(rows, query);

/** History's rows (they come newest answer first), with the Status filter */
export const shownPastRequests = (rows: PastRequestRow[], query: RequestsQuery) =>
  shown(rows, query, (r) => query.status === undefined || r.status === query.status);
