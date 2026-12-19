// The Loans page's logic (#85 10d), kept free of Angular so it's easy to follow
// and to check: a loan's state, the counters, the Owner filter's options, and
// filtering and sorting the list. The page reads its filters from the URL.
import { ParamMap } from '@angular/router';
import { MyLoan, PastLoan } from '../Models/interfaces';
import { dateOnly, todayIso } from './loan-dates';
import { byText } from './sort-options';
import { matchesText, readChoice } from './list-query';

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
const LOAN_SORTS = ['newest', 'oldest', 'title'] as const;
export type LoanSort = (typeof LOAN_SORTS)[number];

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

/** A friend's book I haven't reported returned: I can still ask for more time (#149) */
export function canRequestExtension(loan: MyLoan): boolean {
  return !!loan.ownerUserName && !isWaitingForOwner(loan);
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** "2 days overdue", "due today", "due tomorrow", "due in 3 days"; '' for a loan that's neither overdue nor due soon */
export function dueText(loan: MyLoan, today = todayIso()): string {
  const state = loanState(loan, today);
  const left = daysLeft(loan, today);
  if (state === 'overdue') return `${plural(-left, 'day')} overdue`;
  if (state !== 'dueSoon') return '';
  return left === 0 ? 'due today' : left === 1 ? 'due tomorrow' : `due in ${left} days`;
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


/** Only the owners in the list: friends A → Z, then Shared library */
export function ownerOptions(loans: Owned[]): { value: string; label: string }[] {
  const friends = [...new Set(loans.map((l) => l.ownerUserName).filter((n): n is string => !!n))].sort(byText);
  const options = friends.map((n) => ({ value: n, label: n }));
  if (loans.some((l) => !l.ownerUserName)) options.push({ value: SHARED_LIBRARY_OWNER, label: SHARED_LIBRARY_OWNER });
  return options;
}

export function readLoansQuery(p: ParamMap): LoansQuery {
  const view: LoansView = readChoice(p, 'view', ['history'], 'current');
  return {
    view,
    q: p.get('q') ?? undefined,
    owner: p.get('owner') ?? undefined,
    status: view === 'current' ? readChoice(p, 'status', ['due-soon', 'overdue']) : undefined,
    sort: readChoice(p, 'sort', LOAN_SORTS, DEFAULT_SORT[view]),
  };
}

/** History's rows: search (title, author, owner), Owner, then by return (newest or oldest first) or title */
export function shownPastLoans(loans: PastLoan[], query: LoansQuery): PastLoan[] {
  const rows = loans.filter(
    (l) =>
      matchesText(query.q, l.bookTitle, l.bookAuthor, ownerKey(l)) &&
      (query.owner === undefined || ownerKey(l) === query.owner),
  );
  // The API sends them newest return first
  if (query.sort === 'title') return [...rows].sort((a, b) => byText(a.bookTitle, b.bookTitle));
  return query.sort === 'oldest' ? [...rows].reverse() : rows;
}

/** The rows to show: search (title, author, owner), Owner, status counter, then sorted */
export function shownLoans(loans: MyLoan[], query: LoansQuery, today = todayIso()): MyLoan[] {
  const wanted: LoanState | undefined =
    query.status === 'due-soon' ? 'dueSoon' : query.status === 'overdue' ? 'overdue' : undefined;
  const rows = loans.filter(
    (l) =>
      matchesText(query.q, l.book.title, l.book.author, ownerKey(l)) &&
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
