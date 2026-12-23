import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { BookPopupService } from '../../../Services/book-popup.service';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { UserLinkComponent } from '../../layout/user-link/user-link.component';
import { BehaviorSubject, Observable, combineLatest, firstValueFrom, forkJoin, of } from 'rxjs';
import { catchError, distinctUntilChanged, map, startWith, switchMap } from 'rxjs/operators';
import { ApiResponse, MyBook, MyReservation } from '../../../Models/interfaces';
import { BorrowRequestsService } from '../../../Services/borrow-requests.service';
import { ConfirmService } from '../../../Services/confirm.service';
import { MyBooksCountsService } from '../../../Services/my-books-counts.service';
import { MyBooksService } from '../../../Services/my-books.service';
import { ToastService } from '../../../Services/toast.service';
import { UserActionsService } from '../../../Services/user-actions.service';
import { WithdrawRequestService } from '../../../Services/withdraw-request.service';
import { LendRequestDialogComponent } from './lend-request-dialog.component';
import { LoanDialogComponent } from '../../layout/loan-dialog/loan-dialog.component';
import { formatDay, formatMoment } from '../../../Helpers/loan-dates';
import { isExtensionToAnswer } from '../../../Helpers/owned-books';
import { DATE_AND_TITLE_SORTS } from '../../../Helpers/sort-options';
import { MenuDirective } from '../../layout/menu/menu.directive';
import { FramedRowComponent } from '../../layout/framed-row/framed-row.component';
import { FilterBarComponent, FilterDef } from '../../layout/filter-bar/filter-bar.component';
import {
  DEFAULT_REQUEST_SORT,
  HISTORY_TAGS,
  PastRequestRow,
  RequestRow,
  RequestsView,
  fromExtension,
  fromIncoming,
  fromRequest,
  fromReservation,
  historyStatusOptions,
  inView,
  isReceived,
  joinNames,
  longestWaitingFirst,
  pastRequests,
  readRequestsQuery,
  requestFriendOptions,
  requestOwnerOptions,
  shownPastRequests,
  shownRequests,
} from '../../../Helpers/my-requests';

type ViewState =
  | { kind: 'loading' }
  | { kind: 'error' }
  | { kind: 'ready'; rows: RequestRow[]; books: MyBook[] }; // books: my own, for Approve's dialog

// History is loaded only when it's opened ('idle' until then)
type HistoryState =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'error' }
  | { kind: 'ready'; rows: PastRequestRow[] };

const resultOf = <T,>(res: ApiResponse<T[]>): T[] => {
  if (!res.isSuccess) throw new Error('not loaded');
  return res.result ?? [];
};

// Requests (#85 10a): the books I've asked friends to lend me, with Withdraw, and since #153
// what friends ask me: to borrow my books, or to keep one longer (#149). Replaces the old My
// reservations page. Search, Friend and sort are in the filter bar (10f), kept in the URL.
// Cards: All (the default), Received, Sent (?view=received|sent; again = All) and History
// (10f: my answered requests, ?view=history, no number). The rules are in Helpers/my-requests.ts.
@Component({
  selector: 'app-my-requests',
  standalone: true,
  templateUrl: './my-requests.component.html',
  styleUrls: ['./my-requests.component.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [RouterLink, UserLinkComponent, NgTemplateOutlet, FilterBarComponent, LendRequestDialogComponent, LoanDialogComponent, MenuDirective, FramedRowComponent],
  host: { class: 'nn-compact' }, // the filter bar's search box as on Loans and Owned books
})
export class MyRequestsComponent {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private borrowRequests = inject(BorrowRequestsService);
  private myBooks = inject(MyBooksService);
  private userActions = inject(UserActionsService);
  private withdrawRequests = inject(WithdrawRequestService);
  private confirmDialog = inject(ConfirmService);
  private toast = inject(ToastService);
  private tabCounts = inject(MyBooksCountsService);
  private bookPopup = inject(BookPopupService);
  private refresh$ = new BehaviorSubject<void>(undefined);
  private historyRefresh$ = new BehaviorSubject<void>(undefined);

  readonly fallbackCover = 'assets/images/book-covers/BrownBook.svg';

  constructor() {
    // A change in the book popup (a withdrawn request, a review) reloads both lists
    this.bookPopup.changed$.pipe(takeUntilDestroyed()).subscribe(() => {
      this.refresh$.next();
      this.historyRefresh$.next();
    });
  }

  // The title opens the shell's book popup (#187), sent and received alike
  openBook(bookId: number) {
    this.bookPopup.openById(bookId);
  }
  readonly formatMoment = formatMoment;
  readonly formatDay = formatDay;
  // The same words on every view; the date is when they asked, or (History) when it was answered
  readonly sortOptions = DATE_AND_TITLE_SORTS;
  readonly defaultSort = DEFAULT_REQUEST_SORT;
  readonly historyTags = HISTORY_TAGS;
  readonly isReceived = isReceived;

  readonly state = toSignal(
    this.refresh$.pipe(
      switchMap(() =>
        forkJoin({
          requests: this.borrowRequests.getMine().pipe(map(resultOf)),
          reservations: (this.userActions.getReservedBooks() as Observable<ApiResponse<MyReservation[]>>).pipe(map(resultOf)),
          incoming: this.borrowRequests.getIncoming().pipe(map(resultOf)),
          ownBooks: this.myBooks.getAll().pipe(map(resultOf)),
        }).pipe(
          map(({ requests, reservations, incoming, ownBooks }): ViewState => ({
            kind: 'ready',
            books: ownBooks,
            rows: longestWaitingFirst([
              ...ownBooks.filter(isExtensionToAnswer).map(fromExtension),
              ...incoming.map(fromIncoming),
              ...requests.map(fromRequest),
              ...reservations.map(fromReservation),
            ]),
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

  /** The cards' numbers; null while loading or after an error ("–") */
  readonly counts = computed(() => {
    if (this.state().kind !== 'ready') return null;
    const received = this.allRows().filter(isReceived).length;
    return { all: this.allRows().length, received, sent: this.allRows().length - received };
  });

  // The filters offer only what the list on show has; History has Owner and Status instead
  readonly filterDefs = computed((): FilterDef[] => {
    const view = this.view();
    if (view !== 'history') {
      return [{ key: 'friend', label: 'Friend', allLabel: 'Any friend', options: requestFriendOptions(inView(this.allRows(), view)) }];
    }
    const rows = this.pastRows();
    return [
      { key: 'status', label: 'Status', allLabel: 'Any status', options: historyStatusOptions(rows), kind: 'choices' },
      { key: 'owner', label: 'Owner', allLabel: 'Any owner', options: requestOwnerOptions(rows) },
    ];
  });

  readonly rows = computed(() => shownRequests(this.allRows(), this.query()));
  /** What the view has before search and filters (to tell "nothing here" from "no match") */
  readonly viewTotal = computed(() => inView(this.allRows(), this.view()).length);
  readonly shownPast = computed(() => shownPastRequests(this.pastRows(), this.query()));

  retry() {
    if (this.view() === 'history') this.historyRefresh$.next();
    else this.refresh$.next();
  }

  // ---------- The cards: All, Received, Sent and History; a pressed one again = All ----------
  // Each view has its own filters and sort, so switching clears them
  showView(view: RequestsView) {
    const next = view === this.view() ? 'all' : view;
    if (next === this.view()) return;
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { view: next === 'all' ? null : next, q: null, friend: null, owner: null, status: null, sort: null },
      queryParamsHandling: 'merge',
    });
  }

  // "No requests match": the search box follows the URL, so this clears it too
  clearFilters() {
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { q: null, friend: null, owner: null, status: null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  /** The Friend column: "from anna" (asks me), "anna" (I asked), or the shared library.
   *  The name itself is app-user-link (#144); this is the word before it. */
  friendPrefix(r: RequestRow): string {
    return isReceived(r) ? 'from ' : '';
  }

  /** A friend's book I have: the status line already names them ("anna chooses when
   *  it's back"), so a phone card leaves out the Friend line */
  friendInStatus(r: RequestRow): boolean {
    return r.kind === 'reservation' && !!r.friend;
  }

  // Received: Wants to borrow / Extension. Sent: a shared-library book is reserved in the old
  // sense; everything else is a request.
  tagLabel(r: RequestRow): string {
    if (r.kind === 'incoming') return 'Wants to borrow';
    if (r.kind === 'extension') return 'Extension';
    return r.friend ? 'Requested' : 'Reserved';
  }

  statusDetail(r: RequestRow): string {
    if (r.kind === 'incoming') return '';
    if (r.kind === 'extension') return `until ${formatDay(r.extension?.until)}`;
    // A sent request: the Friend column (a line of its own on phones) says who
    if (r.kind === 'request') return '';
    const back = r.expectedBack ? `, expected back ${formatDay(r.expectedBack)}` : '';
    return r.friend
      ? `lent out${back} · ${r.friend} chooses when it's back`
      : `checked out${back}`;
  }

  // ---------- Received: answering (#153, moved here from Owned books) ----------

  /** The row being answered: its buttons are disabled meanwhile */
  readonly busy = signal<RequestRow | null>(null);
  /** The lend dialog is open for this request: the owner picks the due date (#133) */
  readonly lending = signal<RequestRow | null>(null);
  /** Approve's dialog (the loan dialog's extension mode) is open for this book (#149) */
  readonly approving = signal<MyBook | null>(null);
  // The day Approve saved, for the toast
  private approvedUntil: string | null = null;

  /** The lend dialog says who else asked for the book: they keep waiting */
  othersText(r: RequestRow): string {
    const others = this.allRows()
      .filter((o) => o.kind === 'incoming' && o.bookId === r.bookId && o.id !== r.id)
      .map((o) => o.friend ?? '');
    return others.length
      ? `${joinNames(others)} ${others.length === 1 ? 'keeps' : 'keep'} waiting; when it's back you choose again.`
      : '';
  }

  lend(r: RequestRow) {
    this.lending.set(r);
  }

  async onLendDialogClosed(dueDate: string | null) {
    const r = this.lending();
    this.lending.set(null);
    if (!r || !dueDate) return;
    await this.answer(r, this.borrowRequests.accept(r.id, dueDate), {
      done: `"${r.title}" is lent to ${r.friend}.`,
      icon: 'box-arrow-up-right',
      failure: `Couldn't lend "${r.title}" to ${r.friend}.`,
    });
  }

  async decline(r: RequestRow) {
    const confirmed = await this.confirmDialog.confirm({
      title: `Decline ${r.friend}'s request?`,
      message: `${r.friend} is told you won't lend them "${r.title}" this time. They can ask again later.`,
      confirmLabel: 'Decline',
      danger: true,
      icon: 'x-circle',
    });
    if (!confirmed) return;
    await this.answer(r, this.borrowRequests.decline(r.id), {
      done: `You declined ${r.friend}'s request for "${r.title}".`,
      icon: 'x-circle',
      failure: `Couldn't decline ${r.friend}'s request for "${r.title}".`,
    });
  }

  /** Approve: the loan dialog, starting at the requested day */
  approve(r: RequestRow) {
    const s = this.state();
    const book = s.kind === 'ready' ? s.books.find((b) => b.bookId === r.bookId) : undefined;
    if (book) this.approving.set(book);
  }

  onExtensionApproved(day: string) {
    this.approvedUntil = day;
  }

  onApproveDialogClosed(saved: boolean) {
    const book = this.approving();
    this.approving.set(null);
    if (!saved || !book) return;
    this.toast.success(`${book.lentTo} can keep "${book.title}" until ${formatDay(this.approvedUntil)}.`, 'calendar-check');
    this.afterAnswer();
  }

  /** Decline an extension: no confirm, the due date stays and the friend is told */
  async declineExtension(r: RequestRow) {
    await this.answer(r, this.myBooks.declineExtension(r.bookId), {
      done: `Declined ${r.friend}'s extension request.`,
      icon: 'x-circle',
      failure: "Couldn't decline the extension.",
    });
  }

  // Sends the answer; a toast says how it went. The list reloads either way: if it failed
  // because something changed meanwhile (the friend withdrew, the book came back), it shows that.
  private async answer(r: RequestRow, call: Observable<unknown>, text: { done: string; icon: string; failure: string }) {
    this.busy.set(r);
    try {
      await firstValueFrom(call);
      this.toast.success(text.done, text.icon);
    } catch (err: any) {
      const reason: string | undefined = err?.error?.errorMessages?.[0];
      this.toast.error(reason ? `${text.failure} ${reason}` : text.failure);
    } finally {
      this.busy.set(null);
      this.afterAnswer();
    }
  }

  private afterAnswer() {
    this.tabCounts.refresh();
    this.refresh$.next();
  }

  // Asks first and says how it went (the same as in the Library); then the list reloads.
  // A withdrawn request is history now, so History reloads too next time it's opened.
  async withdraw(r: RequestRow) {
    const withdrawn = await this.withdrawRequests.withdraw({
      title: r.title,
      owner: r.friend,
      requestId: r.kind === 'request' ? r.id : null,
      bookId: r.bookId,
    });
    if (withdrawn) this.refresh$.next();
  }
}
