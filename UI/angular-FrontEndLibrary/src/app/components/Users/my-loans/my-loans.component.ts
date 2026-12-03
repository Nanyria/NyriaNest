import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { BehaviorSubject, of } from 'rxjs';
import { catchError, map, startWith, switchMap } from 'rxjs/operators';
import { MyLoan } from '../../../Models/interfaces';
import { UserActionsService } from '../../../Services/user-actions.service';
import { ToastService } from '../../../Services/toast.service';
import { MyBooksCountsService } from '../../../Services/my-books-counts.service';
import { FilterBarComponent, FilterDef, FilterOption } from '../../layout/filter-bar/filter-bar.component';
import { ReportReturnDialogComponent } from './report-return-dialog.component';
import { formatDay } from '../../../Helpers/loan-dates';
import { isPhysical } from '../../../Helpers/Enums/enum';
import {
  LoanState,
  LoanStatusFilter,
  daysLeft,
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

const SORT_OPTIONS: FilterOption[] = [
  { value: 'due', label: 'Due soonest' },
  { value: 'title', label: 'Title A → Z' },
];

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
@Component({
  selector: 'app-my-loans',
  standalone: true,
  templateUrl: './my-loans.component.html',
  styleUrls: ['./my-loans.component.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [RouterLink, FilterBarComponent, ReportReturnDialogComponent],
  host: { class: 'nn-compact' },
})
export class MyLoansComponent {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private userActions = inject(UserActionsService);
  private toast = inject(ToastService);
  private myBooksCounts = inject(MyBooksCountsService);
  private refresh$ = new BehaviorSubject<void>(undefined);

  readonly fallbackCover = 'assets/images/book-covers/BrownBook.svg';
  readonly formatDay = formatDay;
  readonly isPhysical = isPhysical;
  readonly sortOptions = SORT_OPTIONS;

  /** The loan whose Report returned dialog is open */
  readonly reporting = signal<MyLoan | null>(null);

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

  private readonly loans = computed(() => {
    const s = this.state();
    return s.kind === 'ready' ? s.loans : [];
  });

  /** The counters count every loan, whatever the filters; all 0 with no loans.
   *  null while loading or after an error (no numbers to show then). */
  readonly counts = computed(() => (this.state().kind === 'ready' ? loanCounts(this.loans()) : null));

  readonly filterDefs = computed((): FilterDef[] => [
    { key: 'owner', label: 'Owner', allLabel: 'All owners', options: ownerOptions(this.loans()) },
  ]);

  readonly rows = computed(() => shownLoans(this.loans(), this.query()));

  retry() {
    this.refresh$.next();
  }

  // ---------- The counters: Active shows all; Due soon and Overdue filter (again = all) ----------
  showStatus(status: LoanStatusFilter | null) {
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
