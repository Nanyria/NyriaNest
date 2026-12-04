import { ChangeDetectionStrategy, Component, HostListener, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NgTemplateOutlet } from '@angular/common';
import { ActivatedRoute, ParamMap, Router, RouterLink } from '@angular/router';
import { BehaviorSubject, forkJoin, of } from 'rxjs';
import { catchError, map, startWith, switchMap } from 'rxjs/operators';
import { BorrowRequest, MyBook, StatusHistoryItem } from '../../../Models/interfaces';
import { MyBooksService } from '../../../Services/my-books.service';
import { BorrowRequestsService } from '../../../Services/borrow-requests.service';
import { ToastService } from '../../../Services/toast.service';
import { ConfirmService } from '../../../Services/confirm.service';
import { MyBooksCountsService } from '../../../Services/my-books-counts.service';
import { SORT_AUTHOR, SORT_NEWEST, SORT_OLDEST, SORT_TITLE } from '../../../Helpers/sort-options';
import { isExtensionToAnswer, isLentOut, isReturnToConfirm } from '../../../Helpers/owned-books';
import {
  BookStatusDisplayNames,
  BookStatusEnum,
  BookTypeDisplayNames,
  BookTypeEnums,
  GenreDisplayNames,
  GenreEnums,
} from '../../../Helpers/Enums/enum';
import { PagerComponent } from '../../layout/pager/pager.component';
import { FilterBarComponent, FilterDef, FilterOption, OutsideChip } from '../../layout/filter-bar/filter-bar.component';
import { LoanDialogComponent, LoanDialogMode } from './loan-dialog.component';
import { LostDialogComponent } from './lost-dialog.component';
import { OwnedBookRequestRowComponent } from './owned-book-request-row.component';
import { dateOnly, formatDay, formatMoment, todayIso } from '../../../Helpers/loan-dates';

type ViewState =
  | { kind: 'loading' }
  | { kind: 'error' }
  // requests: friends' open requests for these books; null when they couldn't be loaded
  | { kind: 'ready'; books: MyBook[]; requests: BorrowRequest[] | null };

// The history open under one row
type HistoryState =
  | { bookId: number; kind: 'loading' }
  | { bookId: number; kind: 'error' }
  | { bookId: number; kind: 'ready'; items: StatusHistoryItem[]; showAll: boolean };

const HISTORY_PREVIEW = 5;

// A book just added lands at the top. ISO dates sort correctly as text.
const newestFirst = (books: MyBook[]) =>
  [...books].sort((a, b) => b.dateAdded.localeCompare(a.dateAdded) || b.bookId - a.bookId);

// Newest / oldest = added (the shared sort words, Helpers/sort-options.ts)
type ShelfSort = 'newest' | 'oldest' | 'title' | 'author';

// Where a book is (#85 10c); a book an admin took down counts as taken down even if lent
type ShelfStatus = 'shelf' | 'lent' | 'down';

const STATUS_LABELS: Record<ShelfStatus, string> = {
  shelf: 'At home',
  lent: 'Lent out',
  down: 'Taken down by an admin',
};

// What the Requests and Returns counters show (#85 10h): books friends have asked
// for, and lent books whose borrower says they're back. Not a filter-bar filter
// (the counters are the switch, as on Loans), so the bar's Clear all leaves it.
type ShelfShow = 'requests' | 'returns';

interface ShelfQuery {
  q?: string;
  genre?: GenreEnums;
  bookType?: BookTypeEnums;
  status?: ShelfStatus;
  show?: ShelfShow;
  sort: ShelfSort;
  page: number;
}

const PAGE_SIZE = 10;

const SORT_OPTIONS: FilterOption[] = [SORT_NEWEST, SORT_OLDEST, SORT_TITLE, SORT_AUTHOR];

// The URL query string holds the filters (written by the filter bar), so refresh and
// the Back button keep them. They filter the loaded list instead of calling the API:
// a shelf is small, so every own book is loaded at once.
function readQuery(p: ParamMap): ShelfQuery {
  const num = (k: string) => (p.has(k) ? Number(p.get(k)) : undefined);
  const sort = p.get('sort');
  const status = p.get('status');
  const show = p.get('show');
  return {
    q: p.get('q') ?? undefined,
    genre: num('genre'),
    bookType: num('bookType'),
    status: status === 'shelf' || status === 'lent' || status === 'down' ? status : undefined,
    show: show === 'requests' || show === 'returns' ? show : undefined,
    sort: sort === 'oldest' || sort === 'title' || sort === 'author' ? sort : 'newest',
    page: Math.max(1, Math.floor(num('page') ?? 1) || 1),
  };
}

const byText = (a: string, b: string) => a.localeCompare(b, 'en', { sensitivity: 'base' });

// The books on the user's own shelf, and who has borrowed them (#83).
// Laid out like Manage books.
@Component({
  selector: 'app-my-owned-books',
  standalone: true,
  templateUrl: './my-owned-books.component.html',
  styleUrls: ['./my-owned-books.component.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [RouterLink, NgTemplateOutlet, LoanDialogComponent, LostDialogComponent, PagerComponent, FilterBarComponent, OwnedBookRequestRowComponent],
  host: { class: 'nn-compact' },
})
export class MyOwnedBooksComponent {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private myBooks = inject(MyBooksService);
  private borrowRequests = inject(BorrowRequestsService);
  private toast = inject(ToastService);
  private confirmDialog = inject(ConfirmService);
  private tabCounts = inject(MyBooksCountsService);
  private refresh$ = new BehaviorSubject<void>(undefined);

  readonly historyPreview = HISTORY_PREVIEW;
  readonly fallbackCover = 'assets/images/book-covers/BrownBook.svg';
  readonly formatMoment = formatMoment;
  readonly formatDay = formatDay;

  // The books and the requests for them, loaded together so the counters, the rows'
  // tags and the panels agree. If only the requests fail, the books still show.
  readonly state = toSignal(
    this.refresh$.pipe(
      switchMap(() =>
        forkJoin({
          books: this.myBooks.getAll(),
          requests: this.borrowRequests.getIncoming().pipe(
            map((res) => (res.isSuccess ? res.result ?? [] : null)),
            catchError(() => of(null)),
          ),
        }).pipe(
          map(({ books, requests }): ViewState =>
            books.isSuccess ? { kind: 'ready', books: newestFirst(books.result), requests } : { kind: 'error' },
          ),
          catchError(() => of<ViewState>({ kind: 'error' })),
          startWith<ViewState>({ kind: 'loading' }),
        ),
      ),
    ),
    { initialValue: { kind: 'loading' } as ViewState },
  );

  // The counters above the list. A book an admin took down counts as owned,
  // but neither on the shelf nor lent out. All 0 on an empty shelf; null while
  // loading or after an error.
  readonly counts = computed(() => {
    const s = this.state();
    if (s.kind !== 'ready') return null;
    const lent = s.books.filter((b) => this.isLent(b)).length;
    const withdrawn = s.books.filter((b) => this.isWithdrawn(b) && !this.isLent(b)).length;
    return {
      total: s.books.length,
      onShelf: s.books.length - lent - withdrawn,
      lent,
      // every friend asking, not books: to borrow one, or for more time with it (#149)
      requests: s.requests ? s.requests.length + s.books.filter((b) => this.hasExtensionRequest(b)).length : null,
      returns: s.books.filter((b) => this.hasReportedReturn(b)).length,
    };
  });

  // Each book's open requests, longest waiting first. ISO dates sort correctly as text.
  readonly requestsByBook = computed(() => {
    const s = this.state();
    const byBook = new Map<number, BorrowRequest[]>();
    if (s.kind !== 'ready' || !s.requests) return byBook;
    const sorted = [...s.requests].sort((a, b) => a.requestedAt.localeCompare(b.requestedAt) || a.id - b.id);
    for (const r of sorted) byBook.set(r.bookId, [...(byBook.get(r.bookId) ?? []), r]);
    return byBook;
  });

  requestsFor(b: MyBook): BorrowRequest[] {
    return this.requestsByBook().get(b.bookId) ?? [];
  }

  hasReportedReturn(b: MyBook) {
    return isReturnToConfirm(b);
  }

  // ---------- Search, filters and sorting (the filter bar writes them to the URL) ----------
  readonly query = toSignal(this.route.queryParamMap.pipe(map(readQuery)), {
    initialValue: readQuery(this.route.snapshot.queryParamMap),
  });

  readonly sortOptions = SORT_OPTIONS;

  shelfStatus(b: MyBook): ShelfStatus {
    if (this.isWithdrawn(b)) return 'down';
    return this.isLent(b) ? 'lent' : 'shelf';
  }

  // Only what the shelf actually has, so a filter is never a list of empty choices
  readonly filterDefs = computed((): FilterDef[] => {
    const s = this.state();
    const books = s.kind === 'ready' ? s.books : [];
    const present = <T,>(values: T[]) => [...new Set(values)];
    const genres = present(books.map((b) => b.genre)).sort((a, b) => byText(GenreDisplayNames[a], GenreDisplayNames[b]));
    const formats = present(books.map((b) => b.bookType)).sort((a, b) => a - b);
    const statuses = (['shelf', 'lent', 'down'] as ShelfStatus[]).filter((st) => books.some((b) => this.shelfStatus(b) === st));
    return [
      { key: 'genre', label: 'Genre', allLabel: 'Any genre', options: genres.map((g) => ({ value: String(g), label: GenreDisplayNames[g] })) },
      { key: 'bookType', label: 'Format', allLabel: 'Any format', options: formats.map((t) => ({ value: String(t), label: BookTypeDisplayNames[t] })) },
      { key: 'status', label: 'Status', allLabel: 'Any status', kind: 'choices', options: statuses.map((st) => ({ value: st, label: STATUS_LABELS[st] })) },
    ];
  });

  // The rows to show: the loaded list (newest first) filtered and sorted by the URL
  readonly shownBooks = computed(() => {
    const s = this.state();
    if (s.kind !== 'ready') return [];
    const q = this.query();
    const text = q.q?.trim().toLowerCase();
    const rows = s.books.filter(
      (b) =>
        (!text || b.title.toLowerCase().includes(text) || b.author.toLowerCase().includes(text)) &&
        (q.genre === undefined || b.genre === q.genre) &&
        (q.bookType === undefined || b.bookType === q.bookType) &&
        (q.status === undefined || this.shelfStatus(b) === q.status) &&
        (q.show !== 'requests' || this.requestsFor(b).length > 0 || this.hasExtensionRequest(b)) &&
        (q.show !== 'returns' || this.hasReportedReturn(b)),
    );
    if (q.sort === 'title') return [...rows].sort((a, b) => byText(a.title, b.title));
    if (q.sort === 'author') return [...rows].sort((a, b) => byText(a.author, b.author) || byText(a.title, b.title));
    if (q.sort === 'oldest') return [...rows].reverse();
    return rows;
  });

  readonly pageSize = PAGE_SIZE;

  // The page from the URL, kept inside the list: after deleting the last book
  // on the last page, or with a typed ?page=99, the last page shows instead
  readonly currentPage = computed(() => {
    const lastPage = Math.max(1, Math.ceil(this.shownBooks().length / PAGE_SIZE));
    return Math.min(this.query().page, lastPage);
  });

  // The rows on the current page
  readonly pageBooks = computed(() => {
    const start = (this.currentPage() - 1) * PAGE_SIZE;
    return this.shownBooks().slice(start, start + PAGE_SIZE);
  });

  goToPage(page: number) {
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { page: page === 1 ? null : page },
      queryParamsHandling: 'merge',
    });
  }

  // "No books match": the search box follows the URL, so this clears it too
  clearFilters() {
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { q: null, genre: null, bookType: null, status: null, show: null, page: null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  // ---------- Counters: each filters the list, one at a time; again = all books ----------
  // At home / Lent out set the Filter card's Status; Requests / Returns their own ?show=.
  // Search, Genre and Format stay as they are.
  private setCounter(status: ShelfStatus | null, show: ShelfShow | null) {
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { status, show, page: null },
      queryParamsHandling: 'merge',
    });
  }

  /** A counter at 0 is on (not just nothing matching the search): say so plainly */
  emptyCounterView(): string | null {
    const { show, status } = this.query();
    const c = this.counts();
    if (!show && status === 'shelf' && c?.onShelf === 0) return 'None of your books are at home right now.';
    if (!show && status === 'lent' && c?.lent === 0) return "You haven't lent out any books right now.";
    if (show === 'requests' && c?.requests === 0) return 'No requests from friends right now.';
    if (show === 'returns' && c?.returns === 0) return 'No returns to confirm right now.';
    return null;
  }

  showAll() {
    this.setCounter(null, null);
  }

  showStatus(status: ShelfStatus) {
    const on = this.query().status === status && !this.query().show;
    this.setCounter(on ? null : status, null);
  }

  showOnly(show: ShelfShow) {
    this.setCounter(null, this.query().show === show ? null : show);
  }

  // ---------- Requests: answered in the Requests view (Book · Asked by · Action) ----------
  /** A book friends have asked for: always on the shelf, as a lent book has reservations instead */
  isRequested(b: MyBook) {
    return !this.isWithdrawn(b) && !this.isLent(b) && this.requestsFor(b).length > 0;
  }

  // The counter that's on, as a chip in the filter bar (× = all books again)
  readonly outsideChips = computed((): OutsideChip[] => {
    const show = this.query().show;
    if (!show) return [];
    return [{ key: 'show', filter: 'Show', label: show === 'requests' ? 'Requests' : 'Returns' }];
  });

  /** Everyone else asking for the same book, for the lend confirm */
  othersAsking(b: MyBook, r: BorrowRequest): string[] {
    return this.requestsFor(b).filter((o) => o.id !== r.id).map((o) => o.borrowerUserName);
  }

  // A request was answered under a row: the book may be lent now, and the
  // others asking for it turned into reservations
  onRequestAnswered(b: MyBook) {
    this.afterChange(b.bookId);
  }

  // ---------- Extension requests (#149): in the Requests view, above the book's borrow requests ----------
  hasExtensionRequest(b: MyBook) {
    return isExtensionToAnswer(b);
  }

  /** The rows a book takes in the Requests view: its extension request, then each friend asking */
  requestRowCount(b: MyBook) {
    return this.requestsFor(b).length + (this.hasExtensionRequest(b) ? 1 : 0);
  }

  // Approve: the loan dialog, starting at the requested day. The day it saved, for the toast.
  private approvedUntil: string | null = null;

  onExtensionApproved(day: string) {
    this.approvedUntil = day;
  }

  /** Decline: no confirm, the due date stays and the friend is told */
  declineExtension(b: MyBook) {
    this.actionError.set(null);
    this.myBooks.declineExtension(b.bookId).subscribe({
      next: () => {
        this.toast.success(`Declined ${b.lentTo}'s extension request.`, 'x-circle');
        this.afterChange(b.bookId);
      },
      error: (err) => {
        const reason: string | undefined = err?.error?.errorMessages?.[0];
        this.toast.error(reason ? `Couldn't decline the extension. ${reason}` : "Couldn't decline the extension.");
        this.afterChange(b.bookId); // something changed meanwhile (e.g. the book came back): show it
      },
    });
  }

  // Shown above the list when an action fails
  readonly actionError = signal<string | null>(null);
  readonly history = signal<HistoryState | null>(null);
  readonly loanDialog = signal<{ book: MyBook; mode: LoanDialogMode } | null>(null);
  readonly lostDialog = signal<MyBook | null>(null);

  retry() {
    this.refresh$.next();
  }

  /** "Paperback · Science Fiction", under the author */
  bookMeta(b: MyBook): string {
    return `${BookTypeDisplayNames[b.bookType]} · ${GenreDisplayNames[b.genre]}`;
  }

  // ---------- Status ----------
  isWithdrawn(b: MyBook) {
    return b.adminStatus !== null || b.bookStatus === BookStatusEnum.Lost;
  }

  isLent(b: MyBook) {
    return isLentOut(b);
  }

  isOverdue(b: MyBook) {
    return !!b.dueDate && dateOnly(b.dueDate) < todayIso();
  }

  statusLabel(b: MyBook): string {
    // Removed first: a book can be both, and Removed is the one the owner can't change
    if (b.adminStatus === BookStatusEnum.Removed) return 'Removed by an admin';
    if (b.bookStatus === BookStatusEnum.Lost) return 'Lost';
    if (this.hasReportedReturn(b)) return "Says it's back";
    if (this.isLent(b)) return `Lent to ${b.lentTo}`;
    return this.isRequested(b) ? 'Requested' : 'At home';
  }

  statusClass(b: MyBook): string {
    if (this.isWithdrawn(b)) return 'nn-tag--withdrawn';
    if (this.isRequested(b) || this.hasReportedReturn(b)) return 'nn-tag--reserved';
    if (!this.isLent(b)) return 'nn-tag--available';
    return this.isOverdue(b) ? 'nn-tag--overdue' : 'nn-tag--checked-out';
  }

  loanDetail(b: MyBook): string {
    // A reported return and a request have their own line, with a link to answer
    if (this.isLent(b) && !this.hasReportedReturn(b)) return `since ${formatDay(b.lentOn)} · due ${formatDay(b.dueDate)}`;
    return '';
  }

  // ---------- ⋯ menu (same popover as Manage books) ----------
  placeMenu(event: Event, button: HTMLElement) {
    if ((event as ToggleEvent).newState !== 'open') return;
    const menu = event.target as HTMLElement;
    const r = button.getBoundingClientRect();
    const openUp = r.bottom > window.innerHeight - 180;
    menu.style.right = `${document.documentElement.clientWidth - r.right}px`;
    menu.style.top = openUp ? 'auto' : `${r.bottom + 4}px`;
    menu.style.bottom = openUp ? `${window.innerHeight - r.top + 4}px` : 'auto';
  }

  closeMenu(event: Event) {
    (event.currentTarget as HTMLElement).hidePopover();
  }

  @HostListener('window:scroll')
  @HostListener('window:resize')
  closeOpenMenus() {
    document.querySelectorAll<HTMLElement>('.ob-menu__list:popover-open').forEach((m) => m.hidePopover());
  }

  // ---------- Lend / return ----------
  openLoanDialog(book: MyBook, mode: LoanDialogMode) {
    this.actionError.set(null);
    this.loanDialog.set({ book, mode });
  }

  onLoanDialogClosed(saved: boolean) {
    const open = this.loanDialog();
    this.loanDialog.set(null);
    if (!saved || !open) return;
    const title = open.book.title;
    if (open.mode === 'lend') this.toast.success(`"${title}" is lent out.`, 'box-arrow-up-right');
    else if (open.mode === 'due-date') this.toast.success(`The due date of "${title}" is changed.`, 'calendar-event');
    else if (open.mode === 'extension')
      this.toast.success(`${open.book.lentTo} can keep "${title}" until ${formatDay(this.approvedUntil)}.`, 'calendar-check');
    else this.toast.success(`"${title}" is back on your shelf.`, 'box-arrow-in-down-left');
    this.afterChange(open.book.bookId);
  }

  // ---------- Lost / found (#134) ----------
  /** Lost, and not removed by an admin: the owner can mark it found */
  isLostOnly(b: MyBook) {
    return b.bookStatus === BookStatusEnum.Lost && b.adminStatus !== BookStatusEnum.Removed;
  }

  openLostDialog(book: MyBook) {
    this.actionError.set(null);
    this.lostDialog.set(book);
  }

  onLostDialogClosed(saved: boolean) {
    const book = this.lostDialog();
    this.lostDialog.set(null);
    if (!saved || !book) return;
    this.toast.success('Marked as lost.', 'question-octagon');
    this.afterChange(book.bookId);
  }

  async markFound(b: MyBook) {
    this.actionError.set(null);
    const confirmed = await this.confirmDialog.confirm({
      title: `Found "${b.title}"?`,
      message: 'It goes back on your shelf.',
      confirmLabel: 'Found it',
      icon: 'check-circle',
    });
    if (!confirmed) return;

    this.myBooks.markFound(b.bookId).subscribe({
      next: () => {
        this.toast.success('Marked as found.', 'check-circle');
        this.afterChange(b.bookId);
      },
      error: (err) => this.actionError.set(err?.error?.errorMessages?.[0] ?? `Couldn't mark "${b.title}" as found.`),
    });
  }

  // ---------- History ----------
  isHistoryOpen(b: MyBook) {
    return this.history()?.bookId === b.bookId;
  }

  toggleHistory(b: MyBook) {
    if (this.isHistoryOpen(b)) {
      this.history.set(null);
    } else {
      this.loadHistory(b.bookId);
    }
  }

  showAllHistory() {
    const h = this.history();
    if (h?.kind === 'ready') this.history.set({ ...h, showAll: true });
  }

  historyText(item: StatusHistoryItem): string {
    return item.notes || BookStatusDisplayNames[item.bookStatus];
  }

  loadHistory(bookId: number) {
    this.history.set({ bookId, kind: 'loading' });
    this.myBooks.getHistory(bookId).subscribe({
      next: (res) => {
        if (this.history()?.bookId !== bookId) return; // another row was opened meanwhile
        this.history.set(
          res.isSuccess ? { bookId, kind: 'ready', items: res.result, showAll: false } : { bookId, kind: 'error' },
        );
      },
      error: () => {
        if (this.history()?.bookId === bookId) this.history.set({ bookId, kind: 'error' });
      },
    });
  }

  // ---------- Delete ----------
  async delete(b: MyBook) {
    this.actionError.set(null);
    const lent = this.isLent(b);
    const confirmed = await this.confirmDialog.confirm({
      title: `Delete "${b.title}"?`,
      message: !lent
        ? "This can't be undone."
        : b.lentToFriend
          ? `${b.lentTo} has it and will be told. Delete it anyway? The loan ends too.`
          : `It's marked as lent to ${b.lentTo}. Delete it anyway? The loan is removed too.`,
      confirmLabel: 'Delete',
      danger: true,
      icon: 'trash3',
    });
    if (!confirmed) return;

    // A loan the list didn't know about yet still gets a 409 with the API's message
    this.myBooks.delete(b.bookId, lent).subscribe({
      next: () => {
        this.toast.success(`"${b.title}" was deleted.`, 'trash3');
        if (this.history()?.bookId === b.bookId) this.history.set(null);
        this.refresh$.next(); // its requests are cancelled with it
      },
      error: (err) => this.actionError.set(err?.error?.errorMessages?.[0] ?? `Couldn't delete "${b.title}".`),
    });
  }

  // Reload the list (with the requests: a book coming back reopens its queue),
  // and the open history if it's this book's
  private afterChange(bookId: number) {
    this.refresh$.next();
    this.tabCounts.refresh(); // the tab's count (confirming a return answers one)
    if (this.history()?.bookId === bookId) this.loadHistory(bookId);
  }
}
