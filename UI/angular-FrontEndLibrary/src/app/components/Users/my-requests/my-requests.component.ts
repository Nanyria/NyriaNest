import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, ParamMap, Router, RouterLink } from '@angular/router';
import { BehaviorSubject, Observable, forkJoin, of } from 'rxjs';
import { catchError, map, startWith, switchMap } from 'rxjs/operators';
import { ApiResponse, BorrowRequest, MyReservation } from '../../../Models/interfaces';
import { BorrowRequestsService } from '../../../Services/borrow-requests.service';
import { UserActionsService } from '../../../Services/user-actions.service';
import { WithdrawRequestService } from '../../../Services/withdraw-request.service';
import { formatDay, formatMoment } from '../../../Helpers/loan-dates';
import { SHARED_LIBRARY_OWNER } from '../../../Helpers/my-loans';
import { FilterBarComponent, FilterDef, FilterOption } from '../../layout/filter-bar/filter-bar.component';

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

type ViewState =
  | { kind: 'loading' }
  | { kind: 'error' }
  | { kind: 'ready'; rows: RequestRow[] };

const fromRequest = (r: BorrowRequest): RequestRow => ({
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

const fromReservation = (r: MyReservation): RequestRow => ({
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
const longestWaitingFirst = (rows: RequestRow[]) =>
  [...rows].sort((a, b) => a.waitingSince.localeCompare(b.waitingSince) || a.bookId - b.bookId);

const byText = (a: string, b: string) => a.localeCompare(b, 'en', { sensitivity: 'base' });

// ---------- Search, Owner and sort (#85 10f), in the URL as on Loans ----------
export type RequestSort = 'waiting' | 'title';

export interface RequestsQuery {
  q?: string;
  owner?: string;
  sort: RequestSort;
}

const SORT_OPTIONS: FilterOption[] = [
  { value: 'waiting', label: 'Longest waiting' },
  { value: 'title', label: 'Title A → Z' },
];

export function readRequestsQuery(p: ParamMap): RequestsQuery {
  return {
    q: p.get('q') ?? undefined,
    owner: p.get('owner') ?? undefined,
    sort: p.get('sort') === 'title' ? 'title' : 'waiting',
  };
}

/** The Owner filter's value: the friend's user name, or "Shared library" (as on Loans) */
const ownerKey = (r: RequestRow) => r.owner ?? SHARED_LIBRARY_OWNER;

/** Only the owners in the list: friends A → Z, then Shared library */
export function requestOwnerOptions(rows: RequestRow[]): FilterOption[] {
  const friends = [...new Set(rows.map((r) => r.owner).filter((n): n is string => !!n))].sort(byText);
  const options = friends.map((n) => ({ value: n, label: n }));
  if (rows.some((r) => !r.owner)) options.push({ value: SHARED_LIBRARY_OWNER, label: SHARED_LIBRARY_OWNER });
  return options;
}

/** The rows to show: search (title, author, owner), Owner, then sorted (rows come longest waiting first) */
export function shownRequests(rows: RequestRow[], query: RequestsQuery): RequestRow[] {
  const text = query.q?.trim().toLowerCase();
  const shown = rows.filter(
    (r) =>
      (!text ||
        r.title.toLowerCase().includes(text) ||
        r.author.toLowerCase().includes(text) ||
        ownerKey(r).toLowerCase().includes(text)) &&
      (query.owner === undefined || ownerKey(r) === query.owner),
  );
  return query.sort === 'title' ? [...shown].sort((a, b) => byText(a.title, b.title)) : shown;
}

const resultOf = <T,>(res: ApiResponse<T[]>): T[] => {
  if (!res.isSuccess) throw new Error('not loaded');
  return res.result ?? [];
};

// My requests (#85 10a): the books I've asked friends to lend me, both kinds in one
// list, with Withdraw. Replaces the old My reservations page. Search, Owner and sort
// are in the filter bar (10f), kept in the URL.
@Component({
  selector: 'app-my-requests',
  standalone: true,
  templateUrl: './my-requests.component.html',
  styleUrls: ['./my-requests.component.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [RouterLink, FilterBarComponent],
  host: { class: 'nn-compact' }, // the filter bar's search box as on Loans and Owned books
})
export class MyRequestsComponent {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private borrowRequests = inject(BorrowRequestsService);
  private userActions = inject(UserActionsService);
  private withdrawRequests = inject(WithdrawRequestService);
  private refresh$ = new BehaviorSubject<void>(undefined);

  readonly fallbackCover = 'assets/images/book-covers/BrownBook.svg';
  readonly formatMoment = formatMoment;

  readonly state = toSignal(
    this.refresh$.pipe(
      switchMap(() =>
        forkJoin({
          requests: this.borrowRequests.getMine().pipe(map(resultOf)),
          reservations: (this.userActions.getReservedBooks() as Observable<ApiResponse<MyReservation[]>>).pipe(map(resultOf)),
        }).pipe(
          map(({ requests, reservations }): ViewState => ({
            kind: 'ready',
            rows: longestWaitingFirst([...requests.map(fromRequest), ...reservations.map(fromReservation)]),
          })),
          catchError(() => of<ViewState>({ kind: 'error' })),
          startWith<ViewState>({ kind: 'loading' }),
        ),
      ),
    ),
    { initialValue: { kind: 'loading' } as ViewState },
  );

  readonly sortOptions = SORT_OPTIONS;

  readonly query = toSignal(this.route.queryParamMap.pipe(map(readRequestsQuery)), {
    initialValue: readRequestsQuery(this.route.snapshot.queryParamMap),
  });

  private readonly allRows = computed(() => {
    const s = this.state();
    return s.kind === 'ready' ? s.rows : [];
  });

  readonly filterDefs = computed((): FilterDef[] => [
    { key: 'owner', label: 'Owner', allLabel: 'All owners', options: requestOwnerOptions(this.allRows()) },
  ]);

  readonly rows = computed(() => shownRequests(this.allRows(), this.query()));

  retry() {
    this.refresh$.next();
  }

  // "No requests match": the search box follows the URL, so this clears it too
  clearFilters() {
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { q: null, owner: null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  // A shared-library book is reserved in the old sense; everything else is a request
  tagLabel(r: RequestRow): string {
    return r.owner ? 'Requested' : 'Reserved';
  }

  statusDetail(r: RequestRow): string {
    if (r.kind === 'request') return `waiting for ${r.owner} to answer`;
    const back = r.expectedBack ? `, expected back ${formatDay(r.expectedBack)}` : '';
    return r.owner
      ? `lent out${back} · ${r.owner} chooses when it's back`
      : `checked out${back}`;
  }

  // Asks first and says how it went (the same as in the Library); then the list reloads
  async withdraw(r: RequestRow) {
    const withdrawn = await this.withdrawRequests.withdraw({
      title: r.title,
      owner: r.owner,
      requestId: r.kind === 'request' ? r.id : null,
      bookId: r.bookId,
    });
    if (withdrawn) this.refresh$.next();
  }
}
