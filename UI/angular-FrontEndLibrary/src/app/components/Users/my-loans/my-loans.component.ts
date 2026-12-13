import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { UserLinkComponent } from '../../layout/user-link/user-link.component';
import { BehaviorSubject, combineLatest, of } from 'rxjs';
import { catchError, distinctUntilChanged, map, startWith, switchMap } from 'rxjs/operators';
import { MyLoan, PastLoan } from '../../../Models/interfaces';
import { UserActionsService } from '../../../Services/user-actions.service';
import { ToastService } from '../../../Services/toast.service';
import { MyBooksCountsService } from '../../../Services/my-books-counts.service';
import { BookPopupService } from '../../../Services/book-popup.service';
import { MenuDirective } from '../../layout/menu/menu.directive';
import { FilterBarComponent, FilterDef, FilterOption } from '../../layout/filter-bar/filter-bar.component';
import { ReportReturnDialogComponent } from './report-return-dialog.component';
import { ExtendLoanDialogComponent } from './extend-loan-dialog.component';
import { formatDay, formatMoment } from '../../../Helpers/loan-dates';
import { DATE_AND_TITLE_SORTS } from '../../../Helpers/sort-options';
import { isPhysical } from '../../../Helpers/Enums/enum';
import {
  DEFAULT_SORT,
  LoanState,
  LoanStatusFilter,
  LoansView,
  shownPastLoans,
  daysLeft,
  isWaitingForOwner,
  loanCounts,
  loanState,
  ownerOptions,
  readLoansQuery,
  shownLoans,
} from '../../../Helpers/my-loans';

type ViewState =
  | { kind: 'loading' }
  | { kind: 'error' }
  | { kind: 'ready'; loans: MyLoan[] };

// History is loaded only when it's opened ('idle' until then)
type HistoryState =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'error' }
  | { kind: 'ready'; loans: PastLoan[] };

// The same words on both views; the date is when it was lent (Current) or came back (History)
const SORT_OPTIONS: Record<LoansView, FilterOption[]> = {
  current: DATE_AND_TITLE_SORTS,
  history: DATE_AND_TITLE_SORTS,
};

const TAGS: Record<LoanState, { text: string; cls: string }> = {
  active: { text: 'On loan', cls: 'nn-tag--available' },
  dueSoon: { text: 'Due soon', cls: 'nn-tag--reserved' },
  overdue: { text: 'Overdue', cls: 'nn-tag--overdue' },
  reported: { text: 'Reported returned', cls: 'nn-tag--withdrawn' },
};

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

// Loans (#65, #85 10d): the books I've borrowed, from friends and the shared library.
// The counters filter the list (Due soon, Overdue); search, Owner and sort are in the
// filter bar. Everything is in the URL. The rules are in Helpers/my-loans.ts.
// 10e: Current | History (?view=history): the friends' books I've given back.
@Component({
  selector: 'app-my-loans',
  standalone: true,
  templateUrl: './my-loans.component.html',
  styleUrls: ['./my-loans.component.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [RouterLink, UserLinkComponent, NgTemplateOutlet, FilterBarComponent, ReportReturnDialogComponent, ExtendLoanDialogComponent, MenuDirective],
  host: { class: 'nn-compact' },
})
export class MyLoansComponent {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private userActions = inject(UserActionsService);
  private toast = inject(ToastService);
  private myBooksCounts = inject(MyBooksCountsService);
  private bookPopup = inject(BookPopupService);
  private refresh$ = new BehaviorSubject<void>(undefined);

  readonly fallbackCover = 'assets/images/book-covers/BrownBook.svg';
  readonly formatDay = formatDay;
  readonly formatMoment = formatMoment; // History's dates are moments (when lent, when confirmed)
  readonly isPhysical = isPhysical;
  readonly isWaitingForOwner = isWaitingForOwner;
  readonly sortOptions = SORT_OPTIONS;
  readonly defaultSort = DEFAULT_SORT;

  /** The loan whose Report returned dialog is open */
  readonly reporting = signal<MyLoan | null>(null);
  /** The loan whose Request extension dialog is open (#149) */
  readonly extending = signal<MyLoan | null>(null);

  constructor() {
    // A change in the book popup (a review, a reading state) reloads the list
    this.bookPopup.changed$.pipe(takeUntilDestroyed()).subscribe(() => this.refresh$.next());
  }

  // The title opens the shell's book popup (#187), for borrowed and returned books alike
  openBook(bookId: number) {
    this.bookPopup.openById(bookId);
  }

  readonly state = toSignal(
    this.refresh$.pipe(
      switchMap(() =>
        this.userActions.getBorrowedBooks().pipe(
          map((res): ViewState => (res.isSuccess ? { kind: 'ready', loans: res.result ?? [] } : { kind: 'error' })),
          catchError(() => of<ViewState>({ kind: 'error' })),
          startWith<ViewState>({ kind: 'loading' }),
        ),
      ),
    ),
    { initialValue: { kind: 'loading' } as ViewState },
  );

  readonly query = toSignal(this.route.queryParamMap.pipe(map(readLoansQuery)), {
    initialValue: readLoansQuery(this.route.snapshot.queryParamMap),
  });

  readonly view = computed(() => this.query().view);

  // Loaded when History is opened, and again on Try again
  private historyRefresh$ = new BehaviorSubject<void>(undefined);
  readonly history = toSignal(
    combineLatest([
      this.route.queryParamMap.pipe(map((p) => readLoansQuery(p).view), distinctUntilChanged()),
      this.historyRefresh$,
    ]).pipe(
      switchMap(([view]) =>
        view !== 'history'
          ? of<HistoryState>({ kind: 'idle' })
          : this.userActions.getLoanHistory().pipe(
              map((res): HistoryState => (res.isSuccess ? { kind: 'ready', loans: res.result ?? [] } : { kind: 'error' })),
              catchError(() => of<HistoryState>({ kind: 'error' })),
              startWith<HistoryState>({ kind: 'loading' }),
            ),
      ),
    ),
    { initialValue: { kind: 'idle' } as HistoryState },
  );

  private readonly loans = computed(() => {
    const s = this.state();
    return s.kind === 'ready' ? s.loans : [];
  });

  private readonly pastLoans = computed(() => {
    const h = this.history();
    return h.kind === 'ready' ? h.loans : [];
  });

  /** The counters count every loan, whatever the filters; all 0 with no loans.
   *  null while loading or after an error (no numbers to show then). */
  readonly counts = computed(() => (this.state().kind === 'ready' ? loanCounts(this.loans()) : null));

  // The Owner filter offers the owners of the list on show
  readonly filterDefs = computed((): FilterDef[] => [
    {
      key: 'owner',
      label: 'Owner',
      allLabel: 'Any owner',
      options: ownerOptions(this.view() === 'history' ? this.pastLoans() : this.loans()),
    },
  ]);

  readonly rows = computed(() => shownLoans(this.loans(), this.query()));
  readonly pastRows = computed(() => shownPastLoans(this.pastLoans(), this.query()));

  retry() {
    if (this.view() === 'history') this.historyRefresh$.next();
    else this.refresh$.next();
  }

  // ---------- The History counter: the loans given back; again = all current loans ----------
  // Current and History have their own filters and sort, so switching between them clears them
  showHistory() {
    this.switchView(this.view() === 'history' ? 'current' : 'history');
  }

  private switchView(view: LoansView, status: LoanStatusFilter | null = null) {
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { view: view === 'history' ? 'history' : null, status, q: null, owner: null, sort: null },
      queryParamsHandling: 'merge',
    });
  }

  // ---------- The counters: Active shows all; Due soon and Overdue filter (again = all) ----------
  showStatus(status: LoanStatusFilter | null) {
    // From History: back to the current loans, this counter's
    if (this.view() === 'history') {
      this.switchView('current', status);
      return;
    }
    const next = status === this.query().status ? null : status;
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { status: next },
      queryParamsHandling: 'merge',
    });
  }

  // "No loans match": the search box follows the URL, so this clears it too
  clearFilters() {
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { q: null, owner: null, status: null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  // ---------- Report returned (physical books: they're handed back to the owner) ----------
  // Saved: say so, reload the list (the row now waits for the owner) and the tab counts
  onReportClosed(saved: boolean) {
    const loan = this.reporting();
    this.reporting.set(null);
    if (!saved || !loan) return;
    this.toast.success(`Reported returned. ${loan.ownerUserName} will confirm.`);
    this.refresh$.next();
    this.myBooksCounts.refresh();
  }

  // ---------- Request extension (a friend's book; the owner approves or declines, #149) ----------
  /** A friend's book I haven't reported returned: I can still ask for more time */
  canRequestExtension(loan: MyLoan): boolean {
    return !!loan.ownerUserName && !isWaitingForOwner(loan);
  }

  // Sent: say so and reload the list (the row now shows the requested day)
  onExtendClosed(requested: string | null) {
    const loan = this.extending();
    this.extending.set(null);
    if (!requested || !loan) return;
    this.toast.success(`Requested an extension from ${loan.ownerUserName} until ${formatDay(requested)}.`);
    this.refresh$.next();
  }

  // ---------- One row ----------
  tag(loan: MyLoan) {
    return TAGS[loanState(loan)];
  }

  /** The line under the tag */
  detail(loan: MyLoan): string {
    switch (loanState(loan)) {
      case 'reported':
        return `on ${formatDay(loan.reportedReturnedDate)} · waiting for ${loan.ownerUserName} to confirm`;
      case 'overdue':
        return `${plural(-daysLeft(loan), 'day')} overdue`;
      case 'dueSoon': {
        const left = daysLeft(loan);
        return left === 0 ? 'due today' : left === 1 ? 'due tomorrow' : `due in ${left} days`;
      }
      default:
        return '';
    }
  }
}
