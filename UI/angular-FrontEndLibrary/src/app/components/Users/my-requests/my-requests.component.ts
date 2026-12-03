import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { BehaviorSubject, Observable, combineLatest, forkJoin, of } from 'rxjs';
import { catchError, distinctUntilChanged, map, startWith, switchMap } from 'rxjs/operators';
import { ApiResponse, MyReservation } from '../../../Models/interfaces';
import { BorrowRequestsService } from '../../../Services/borrow-requests.service';
import { UserActionsService } from '../../../Services/user-actions.service';
import { WithdrawRequestService } from '../../../Services/withdraw-request.service';
import { formatDay, formatMoment } from '../../../Helpers/loan-dates';
import { DATE_AND_TITLE_SORTS } from '../../../Helpers/sort-options';
import { FilterBarComponent, FilterDef, FilterOption } from '../../layout/filter-bar/filter-bar.component';
import {
  DEFAULT_REQUEST_SORT,
  HISTORY_TAGS,
  PastRequestRow,
  RequestRow,
  RequestsView,
  fromRequest,
  fromReservation,
  historyStatusOptions,
  longestWaitingFirst,
  pastRequests,
  readRequestsQuery,
  requestOwnerOptions,
  shownPastRequests,
  shownRequests,
} from '../../../Helpers/my-requests';

type ViewState =
  | { kind: 'loading' }
  | { kind: 'error' }
  | { kind: 'ready'; rows: RequestRow[] };

// History is loaded only when it's opened ('idle' until then)
type HistoryState =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'error' }
  | { kind: 'ready'; rows: PastRequestRow[] };

// The same words on both views; the date is when I asked (Current) or it was answered (History)
const SORT_OPTIONS: Record<RequestsView, FilterOption[]> = {
  current: DATE_AND_TITLE_SORTS,
  history: DATE_AND_TITLE_SORTS,
};

const resultOf = <T,>(res: ApiResponse<T[]>): T[] => {
  if (!res.isSuccess) throw new Error('not loaded');
  return res.result ?? [];
};

// Requests (#85 10a): the books I've asked friends to lend me, both kinds in one list, with
// Withdraw. Replaces the old My reservations page. Search, Owner and sort are in the filter
// bar (10f), kept in the URL. Two cards as on Loans: Requested (the open ones) and History
// (10f: the answered ones, ?view=history, no number). The rules are in Helpers/my-requests.ts.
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
  private historyRefresh$ = new BehaviorSubject<void>(undefined);

  readonly fallbackCover = 'assets/images/book-covers/BrownBook.svg';
  readonly formatMoment = formatMoment;
  readonly sortOptions = SORT_OPTIONS;
  readonly defaultSort = DEFAULT_REQUEST_SORT;
  readonly historyTags = HISTORY_TAGS;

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

  readonly query = toSignal(this.route.queryParamMap.pipe(map(readRequestsQuery)), {
    initialValue: readRequestsQuery(this.route.snapshot.queryParamMap),
  });

  readonly view = computed(() => this.query().view);

  // Loaded when History is opened, and again on Try again
  readonly history = toSignal(
    combineLatest([
      this.route.queryParamMap.pipe(map((p) => readRequestsQuery(p).view), distinctUntilChanged()),
      this.historyRefresh$,
    ]).pipe(
      switchMap(([view]) =>
        view !== 'history'
          ? of<HistoryState>({ kind: 'idle' })
          : this.borrowRequests.getMine(true).pipe(
              map((res): HistoryState => ({ kind: 'ready', rows: pastRequests(resultOf(res)) })),
              catchError(() => of<HistoryState>({ kind: 'error' })),
              startWith<HistoryState>({ kind: 'loading' }),
            ),
      ),
    ),
    { initialValue: { kind: 'idle' } as HistoryState },
  );

  private readonly allRows = computed(() => {
    const s = this.state();
    return s.kind === 'ready' ? s.rows : [];
  });

  private readonly pastRows = computed(() => {
    const h = this.history();
    return h.kind === 'ready' ? h.rows : [];
  });

  /** The Requested card: every open request; null while loading or after an error ("–") */
  readonly openCount = computed(() => (this.state().kind === 'ready' ? this.allRows().length : null));

  // The filters offer only what the list on show has; History adds Status
  readonly filterDefs = computed((): FilterDef[] => {
    if (this.view() === 'current') {
      return [{ key: 'owner', label: 'Owner', allLabel: 'All owners', options: requestOwnerOptions(this.allRows()) }];
    }
    const rows = this.pastRows();
    return [
      { key: 'status', label: 'Status', allLabel: 'Any status', options: historyStatusOptions(rows), kind: 'choices' },
      { key: 'owner', label: 'Owner', allLabel: 'All owners', options: requestOwnerOptions(rows) },
    ];
  });

  readonly rows = computed(() => shownRequests(this.allRows(), this.query()));
  readonly shownPast = computed(() => shownPastRequests(this.pastRows(), this.query()));

  retry() {
    if (this.view() === 'history') this.historyRefresh$.next();
    else this.refresh$.next();
  }

  // ---------- The cards: Requested (current) and History; History again = back ----------
  // Each view has its own filters and sort, so switching clears them
  showView(view: RequestsView) {
    const next = view === 'history' && this.view() === 'history' ? 'current' : view;
    if (next === this.view()) return;
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { view: next === 'history' ? 'history' : null, q: null, owner: null, status: null, sort: null },
      queryParamsHandling: 'merge',
    });
  }

  // "No requests match": the search box follows the URL, so this clears it too
  clearFilters() {
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { q: null, owner: null, status: null },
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

  // Asks first and says how it went (the same as in the Library); then the list reloads.
  // A withdrawn request is history now, so History reloads too next time it's opened.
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
