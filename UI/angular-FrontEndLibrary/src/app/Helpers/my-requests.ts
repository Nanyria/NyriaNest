// The Requests page's logic (#85 10a, 10f, #153), kept free of Angular as on Loans (my-loans.ts):
// the rows, the URL query, the Friend, Owner and Status filters' options, filtering and sorting.
import { ParamMap } from '@angular/router';
import { BorrowRequest, MyBook, MyReservation } from '../Models/interfaces';
import { BorrowRequestStatus } from './Enums/enum';
import { SHARED_LIBRARY_OWNER } from './my-loans';

// ---------- Current: what I've asked for (sent) and what friends ask me (received, #153) ----------

// Sent: an open request (the book was free when I asked) or a reservation (it was lent out).
// To the friend both are "Requested": when the book is free, the owner chooses between
// everyone who asked, so there's no place in line to show.
// Received: a friend asks to borrow one of my books (incoming), or the friend who has it asks
// for more time (extension, #149).
export type RequestKind = 'request' | 'reservation' | 'incoming' | 'extension';

export interface RequestRow {
  kind: RequestKind;
  id: number;                  // the request's id, the reservation's, or for an extension the book's
  bookId: number;
  title: string;
  author: string;
  cover: string | null;
  friend: string | null;       // sent: the owner (null = a shared-library book); received: who asks
  waitingSince: string | null; // null for an extension: the loan keeps no date for the ask
  expectedBack: string | null;
  extension: { until: string; due: string | null; waiting: string[] } | null;
}

export const isReceived = (r: RequestRow): boolean => r.kind === 'incoming' || r.kind === 'extension';

export const fromRequest = (r: BorrowRequest): RequestRow => ({
  kind: 'request',
  id: r.id,
  bookId: r.bookId,
  title: r.bookTitle,
  author: r.bookAuthor,
  cover: r.coverImagePath,
  friend: r.ownerUserName,
  waitingSince: r.requestedAt,
  expectedBack: null,
  extension: null,
});

export const fromReservation = (r: MyReservation): RequestRow => ({
  kind: 'reservation',
  id: r.id,
  bookId: r.bookId,
  title: r.book.title,
  author: r.book.author,
  cover: r.book.coverImagePath,
  friend: r.ownerUserName,
  waitingSince: r.reservationDate,
  expectedBack: r.expectedBackDate,
  extension: null,
});

/** A friend asks to borrow one of my books (GET incoming) */
export const fromIncoming = (r: BorrowRequest): RequestRow => ({
  ...fromRequest(r),
  kind: 'incoming',
  friend: r.borrowerUserName,
});

/** The friend who has my book asks to keep it longer (#149): only books with an open ask */
export const fromExtension = (b: MyBook): RequestRow => ({
  kind: 'extension',
  id: b.bookId,
  bookId: b.bookId,
  title: b.title,
  author: b.author,
  cover: b.coverImagePath ?? null,
  friend: b.lentTo,
  waitingSince: null,
  expectedBack: null,
  extension: { until: b.requestedDueDate ?? '', due: b.dueDate, waiting: b.waitingFriends ?? [] },
});

/** "Bo", "Bo and Cy", "Bo, Cy and Di": the others asking, in the lend dialog */
export function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

// Extensions first (about a loan running now), then what friends ask me, then what I asked
const GROUP: Record<RequestKind, number> = { extension: 0, incoming: 1, request: 2, reservation: 2 };

/** The default order: by group, longest waiting first in each. ISO dates sort correctly as text. */
export const longestWaitingFirst = (rows: RequestRow[]) =>
  [...rows].sort(
    (a, b) => GROUP[a.kind] - GROUP[b.kind] || (a.waitingSince ?? '').localeCompare(b.waitingSince ?? '') || a.bookId - b.bookId,
  );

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

// ---------- The query: view, search, Friend / Owner, Status (History) and sort, in the URL ----------

/** All (the default): received and sent in one list; Received and Sent: one side (#153);
 *  History: my answered requests (10f) */
export type RequestsView = 'all' | 'received' | 'sent' | 'history';

/** The shared sort words (Helpers/sort-options.ts). Newest / oldest: the open ones by when they
 *  asked (oldest first = longest waiting), History by when it was answered. */
export type RequestSort = 'newest' | 'oldest' | 'title';

/** Open ones: oldest first (longest waiting on top). History: newest first (the latest answer). */
export const DEFAULT_REQUEST_SORT: Record<RequestsView, RequestSort> = {
  all: 'oldest',
  received: 'oldest',
  sent: 'oldest',
  history: 'newest',
};

export interface RequestsQuery {
  view: RequestsView;
  q?: string;
  friend?: string;        // All, Received and Sent
  owner?: string;         // History
  status?: HistoryStatus; // History
  sort: RequestSort;
}

export function readRequestsQuery(p: ParamMap): RequestsQuery {
  const v = p.get('view');
  const view: RequestsView = v === 'received' || v === 'sent' || v === 'history' ? v : 'all';
  const status = p.get('status') as HistoryStatus | null;
  return {
    view,
    q: p.get('q') ?? undefined,
    friend: view !== 'history' ? (p.get('friend') ?? undefined) : undefined,
    owner: view === 'history' ? (p.get('owner') ?? undefined) : undefined,
    status: view === 'history' && status && status in HISTORY_TAGS ? status : undefined,
    sort: readSort(p.get('sort'), DEFAULT_REQUEST_SORT[view]),
  };
}

function readSort(value: string | null, fallback: RequestSort): RequestSort {
  return value === 'newest' || value === 'oldest' || value === 'title' ? value : fallback;
}

/** The Friend / Owner filter's value: the user name, or "Shared library" (as on Loans) */
const whoKey = (name: string | null) => name ?? SHARED_LIBRARY_OWNER;

const byText = (a: string, b: string) => a.localeCompare(b, 'en', { sensitivity: 'base' });

/** Only the names in the list: friends A → Z, then Shared library */
function whoOptions(names: (string | null)[]): { value: string; label: string }[] {
  const friends = [...new Set(names.filter((n): n is string => !!n))].sort(byText);
  const options = friends.map((n) => ({ value: n, label: n }));
  if (names.some((n) => !n)) options.push({ value: SHARED_LIBRARY_OWNER, label: SHARED_LIBRARY_OWNER });
  return options;
}

/** History's Owner filter */
export const requestOwnerOptions = (rows: PastRequestRow[]) => whoOptions(rows.map((r) => r.owner));

/** The Friend filter: the owners I asked and the friends asking me */
export const requestFriendOptions = (rows: RequestRow[]) => whoOptions(rows.map((r) => r.friend));

/** The rows a view shows, before search and filters */
export const inView = (rows: RequestRow[], view: RequestsView) =>
  view === 'all' ? rows : rows.filter((r) => isReceived(r) === (view === 'received'));

/** Search on title, author and the name */
const matches = (r: { title: string; author: string }, name: string | null, q: string | undefined) => {
  const text = q?.trim().toLowerCase();
  return (
    !text ||
    r.title.toLowerCase().includes(text) ||
    r.author.toLowerCase().includes(text) ||
    whoKey(name).toLowerCase().includes(text)
  );
};

/** All, Received or Sent: the view's rows, searched and filtered, then sorted. They come in the
 *  default order; Newest first turns each group around, and Title A → Z ignores the groups. */
export function shownRequests(rows: RequestRow[], query: RequestsQuery): RequestRow[] {
  const kept = inView(rows, query.view).filter(
    (r) => matches(r, r.friend, query.q) && (query.friend === undefined || whoKey(r.friend) === query.friend),
  );
  if (query.sort === 'title') return [...kept].sort((a, b) => byText(a.title, b.title));
  if (query.sort === 'oldest') return kept;
  return [...kept].sort((a, b) => GROUP[a.kind] - GROUP[b.kind] || (b.waitingSince ?? '').localeCompare(a.waitingSince ?? ''));
}

/** History's rows (they come newest answer first), with the Owner and Status filters */
export function shownPastRequests(rows: PastRequestRow[], query: RequestsQuery): PastRequestRow[] {
  const kept = rows.filter(
    (r) =>
      matches(r, r.owner, query.q) &&
      (query.owner === undefined || whoKey(r.owner) === query.owner) &&
      (query.status === undefined || r.status === query.status),
  );
  if (query.sort === 'title') return [...kept].sort((a, b) => byText(a.title, b.title));
  return query.sort === 'newest' ? kept : [...kept].reverse();
}
