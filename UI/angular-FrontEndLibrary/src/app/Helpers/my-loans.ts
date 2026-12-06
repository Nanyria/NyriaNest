// The Loans page's logic (#85 10d), kept free of Angular so it's easy to follow
// and to check: a loan's state, the counters, the Owner filter's options, and
// filtering and sorting the list. The page reads its filters from the URL.
import { ParamMap } from '@angular/router';
import { MyLoan, PastLoan } from '../Models/interfaces';
import { dateOnly, todayIso } from './loan-dates';

/** I reported the book returned; waiting for the owner to confirm (#85). The owner's
 *  side of it is isReturnToConfirm in owned-books.ts. */
export const isWaitingForOwner = (loan: MyLoan): boolean => !!loan.reportedReturnedDate;

/** Due within this many days (today included) = "Due soon" */
export const DUE_SOON_DAYS = 7;

/** The Owner filter's value for shared-library loans. Has a space, so it can't be a user name. */
export const SHARED_LIBRARY_OWNER = 'Shared library';

/**
 * - reported: I said I returned it; waiting for the owner to confirm. No due marks then.
 * - overdue: the due day is before today
 * - dueSoon: due today or within DUE_SOON_DAYS
 * - active: none of these
 */
export type LoanState = 'reported' | 'overdue' | 'dueSoon' | 'active';

/** The counters that filter: Active (no param) shows them all */
export type LoanStatusFilter = 'due-soon' | 'overdue';

/** Current = the loans I have now (the default); History = the ones I've given back (10e) */
export type LoansView = 'current' | 'history';

/** The shared sort words (Helpers/sort-options.ts). Newest / oldest: Current by when it was lent
 *  (oldest first = due soonest, a friend's loan always runs a month), History by when it came back. */
export type LoanSort = 'newest' | 'oldest' | 'title';

/** Current: oldest first (what's due soonest on top). History: newest first (the latest return). */
export const DEFAULT_SORT: Record<LoansView, LoanSort> = { current: 'oldest', history: 'newest' };

export interface LoansQuery {
  view: LoansView;
  q?: string;
  owner?: string;
  status?: LoanStatusFilter; // Current only
  sort: LoanSort;
}

export interface LoanCounts {
  active: number;
  dueSoon: number;
  overdue: number;
}

/** Whole days from one "yyyy-MM-dd" to another (negative if `to` is earlier) */
export function daysBetween(from: string, to: string): number {
  const ms = Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`);
  return Math.round(ms / 86_400_000);
}

/** Days left until the due day: 0 = due today, -2 = two days overdue */
export function daysLeft(loan: MyLoan, today = todayIso()): number {
  return daysBetween(today, dateOnly(loan.returnDate));
}

export function loanState(loan: MyLoan, today = todayIso()): LoanState {
  if (isWaitingForOwner(loan)) return 'reported';
  const left = daysLeft(loan, today);
  if (left < 0) return 'overdue';
  return left <= DUE_SOON_DAYS ? 'dueSoon' : 'active';
}

/** Active counts every current loan; a reported return is in neither Due soon nor Overdue */
export function loanCounts(loans: MyLoan[], today = todayIso()): LoanCounts {
  const states = loans.map((l) => loanState(l, today));
  return {
    active: loans.length,
    dueSoon: states.filter((s) => s === 'dueSoon').length,
    overdue: states.filter((s) => s === 'overdue').length,
  };
}

/** Whose book it was: a current loan or a past one */
type Owned = { ownerUserName: string | null };

/** The Owner filter's value for a loan: the friend's user name, or SHARED_LIBRARY_OWNER */
export function ownerKey(loan: Owned): string {
  return loan.ownerUserName ?? SHARED_LIBRARY_OWNER;
}

const byText = (a: string, b: string) => a.localeCompare(b, 'en', { sensitivity: 'base' });

/** Only the owners in the list: friends A → Z, then Shared library */
export function ownerOptions(loans: Owned[]): { value: string; label: string }[] {
  const friends = [...new Set(loans.map((l) => l.ownerUserName).filter((n): n is string => !!n))].sort(byText);
  const options = friends.map((n) => ({ value: n, label: n }));
  if (loans.some((l) => !l.ownerUserName)) options.push({ value: SHARED_LIBRARY_OWNER, label: SHARED_LIBRARY_OWNER });
  return options;
}

export function readLoansQuery(p: ParamMap): LoansQuery {
  const view: LoansView = p.get('view') === 'history' ? 'history' : 'current';
  const status = p.get('status');
  return {
    view,
    q: p.get('q') ?? undefined,
    owner: p.get('owner') ?? undefined,
    status: view === 'current' && (status === 'due-soon' || status === 'overdue') ? status : undefined,
    sort: readSort(p.get('sort'), DEFAULT_SORT[view]),
  };
}

function readSort(value: string | null, fallback: LoanSort): LoanSort {
  return value === 'newest' || value === 'oldest' || value === 'title' ? value : fallback;
}

/** History's rows: search (title, author, owner), Owner, then by return (newest or oldest first) or title */
export function shownPastLoans(loans: PastLoan[], query: LoansQuery): PastLoan[] {
  const text = query.q?.trim().toLowerCase();
  const rows = loans.filter(
    (l) =>
      (!text ||
        l.bookTitle.toLowerCase().includes(text) ||
        l.bookAuthor.toLowerCase().includes(text) ||
        ownerKey(l).toLowerCase().includes(text)) &&
      (query.owner === undefined || ownerKey(l) === query.owner),
  );
  // The API sends them newest return first
  if (query.sort === 'title') return [...rows].sort((a, b) => byText(a.bookTitle, b.bookTitle));
  return query.sort === 'oldest' ? [...rows].reverse() : rows;
}

/** The rows to show: search (title, author, owner), Owner, status counter, then sorted */
export function shownLoans(loans: MyLoan[], query: LoansQuery, today = todayIso()): MyLoan[] {
  const text = query.q?.trim().toLowerCase();
  const wanted: LoanState | undefined =
    query.status === 'due-soon' ? 'dueSoon' : query.status === 'overdue' ? 'overdue' : undefined;
  const rows = loans.filter(
    (l) =>
      (!text ||
        l.book.title.toLowerCase().includes(text) ||
        l.book.author.toLowerCase().includes(text) ||
        ownerKey(l).toLowerCase().includes(text)) &&
      (query.owner === undefined || ownerKey(l) === query.owner) &&
      (wanted === undefined || loanState(l, today) === wanted),
  );
  if (query.sort === 'title') return [...rows].sort((a, b) => byText(a.book.title, b.book.title));
  // By when it was lent (oldest first = due soonest); reported returns last either way
  // (nothing is due any more), ties by title. ISO dates sort correctly as text.
  const newestFirst = query.sort === 'newest' ? -1 : 1;
  return [...rows].sort(
    (a, b) =>
      Number(isWaitingForOwner(a)) - Number(isWaitingForOwner(b)) ||
      newestFirst * a.checkOutDate.localeCompare(b.checkOutDate) ||
      byText(a.book.title, b.book.title),
  );
}
