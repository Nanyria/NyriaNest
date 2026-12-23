import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { NgTemplateOutlet } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { UserLinkComponent } from '../../layout/user-link/user-link.component';
import { BehaviorSubject, forkJoin, of } from 'rxjs';
import { catchError, map, startWith, switchMap } from 'rxjs/operators';
import { BorrowRequest, EbookStorageDto, MyBook, StatusHistoryItem } from '../../../Models/interfaces';
import { formatFileSize, formatStorage } from '../../../Helpers/book-form';
import { openReader } from '../../../Helpers/reader';
import { MyBooksService } from '../../../Services/my-books.service';
import { BorrowRequestsService } from '../../../Services/borrow-requests.service';
import { ToastService } from '../../../Services/toast.service';
import { ConfirmService } from '../../../Services/confirm.service';
import { MyBooksCountsService } from '../../../Services/my-books-counts.service';
import { FriendsService } from '../../../Services/friends.service';
import { BookPopupService } from '../../../Services/book-popup.service';
import { barPercent } from '../../../Helpers/stat-bar';
import { ScrollStripComponent } from '../../layout/scroll-strip/scroll-strip.component';
import { SORT_AUTHOR, SORT_NEWEST, SORT_OLDEST, SORT_TITLE } from '../../../Helpers/sort-options';
import {
  SHELF_FORMAT_LABELS,
  SHELF_STATUS_LABELS,
  ShelfFormat,
  ShelfShow,
  ShelfStatus,
  isEbook,
  isExtensionToAnswer,
  isLentOut,
  isReturnToConfirm,
  isWithdrawn,
  newestFirst,
  readShelfQuery,
  shelfCounts,
  shelfFilterOptions,
  shownShelfBooks,
} from '../../../Helpers/owned-books';
import { BookStatusDisplayNames, BookStatusEnum, BookTypeDisplayNames, GenreDisplayNames, ReadingStateDisplayNames, ReadingStateEnum } from '../../../Helpers/Enums/enum';
import { otherReadingStates, readingFilterLabel, readingPercent, readingStateSavedMessage } from '../../../Helpers/reading-state';
import { BookService } from '../../../Services/book.services';
import { PagerComponent } from '../../layout/pager/pager.component';
import { FilterBarComponent, FilterDef, FilterOption, OutsideChip } from '../../layout/filter-bar/filter-bar.component';
import { LoanDialogComponent, LoanDialogMode } from '../../layout/loan-dialog/loan-dialog.component';
import { LostDialogComponent } from './lost-dialog.component';
import { MenuDirective } from '../../layout/menu/menu.directive';
import { dateOnly, formatDay, formatMoment, todayIso } from '../../../Helpers/loan-dates';

type ViewState =
  | { kind: 'loading' }
  | { kind: 'error' }
  // requests: friends' open requests for these books; null when they couldn't be loaded
  // storage: how much my e-book files use (#87); sharing: how many friends I share each
  // format with. Each null when it couldn't be loaded.
  | {
      kind: 'ready';
      books: MyBook[];
      requests: BorrowRequest[] | null;
      storage: EbookStorageDto | null;
      sharing: SharingCounts | null;
    };

/** Friends I share each format with, of my limits: the format counters' notes (#87) */
interface SharingCounts {
  physicalUsed: number;
  physicalLimit: number;
  ebooksUsed: number;
  ebooksLimit: number;
}


/** One meter on a wide format card: an icon, how full (0-100) and a short figure */
interface CardMeter {
  icon: string;
  figure: string;
  percent: number;
}

// The history open under one row
type HistoryState =
  | { bookId: number; kind: 'loading' }
  | { bookId: number; kind: 'error' }
  | { bookId: number; kind: 'ready'; items: StatusHistoryItem[]; showAll: boolean };

const HISTORY_PREVIEW = 5;

const PAGE_SIZE = 10;

// Newest / oldest = added (the shared sort words, Helpers/sort-options.ts)
const SORT_OPTIONS: FilterOption[] = [SORT_NEWEST, SORT_OLDEST, SORT_TITLE, SORT_AUTHOR];

// The books on the user's own shelf, and who has borrowed them (#83).
// Laid out like Manage books.
@Component({
  selector: 'app-my-owned-books',
  standalone: true,
  templateUrl: './my-owned-books.component.html',
  styleUrls: ['./my-owned-books.component.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [RouterLink, UserLinkComponent, NgTemplateOutlet, LoanDialogComponent, LostDialogComponent, PagerComponent, FilterBarComponent, MenuDirective, ScrollStripComponent],
  host: { class: 'nn-compact' },
})
export class MyOwnedBooksComponent {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private myBooks = inject(MyBooksService);
  private bookService = inject(BookService);
  private borrowRequests = inject(BorrowRequestsService);
  private toast = inject(ToastService);
  private confirmDialog = inject(ConfirmService);
  private tabCounts = inject(MyBooksCountsService);
  private friends = inject(FriendsService);
  private bookPopup = inject(BookPopupService);
  private refresh$ = new BehaviorSubject<void>(undefined);

  readonly historyPreview = HISTORY_PREVIEW;
  readonly fallbackCover = 'assets/images/book-covers/BrownBook.svg';
  readonly formatMoment = formatMoment;
  readonly formatDay = formatDay;

  constructor() {
    // #153: friends' requests are answered on the Requests page; an old link goes there
    if (this.route.snapshot.queryParamMap.get('show') === 'requests') {
      this.router.navigate(['/my/requests'], { queryParams: { view: 'received' }, replaceUrl: true });
    }
    // A change in the book popup (a reading state, a review) reloads the list
    this.bookPopup.changed$.pipe(takeUntilDestroyed()).subscribe(() => this.refresh$.next());
  }

  // The title opens the shell's book popup (#187): ratings, reviews and the reading state
  openBook(b: MyBook) {
    this.bookPopup.openById(b.bookId);
  }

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
          storage: this.myBooks.getStorage().pipe(
            map((res) => (res.isSuccess ? res.result : null)),
            catchError(() => of(null)),
          ),
          // How many friends I share each format with, of my limits (ADR 0005)
          sharing: this.friends.getOverview().pipe(
            map((res): SharingCounts | null =>
              res.isSuccess
                ? {
                    physicalUsed: res.result.physicalLibraryUsed,
                    physicalLimit: res.result.physicalLibraryLimit,
                    ebooksUsed: res.result.ebooksUsed,
                    ebooksLimit: res.result.ebooksLimit,
                  }
                : null,
            ),
            catchError(() => of(null)),
          ),
        }).pipe(
          map(({ books, requests, storage, sharing }): ViewState =>
            books.isSuccess
              ? { kind: 'ready', books: newestFirst(books.result), requests, storage, sharing }
              : { kind: 'error' },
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
    return s.kind === 'ready' ? shelfCounts(s.books) : null;
  });

  // The framed counters' pills (#214), also their names for screen readers (the pill isn't
  // read out): the count, then on the formats who I share them with (#87) and, on e-books,
  // my storage, also with no e-books yet; returns that wait for me. Sharing is changed on
  // the Friends page (the counters are buttons, so they can't link there).
  readonly cardTips = computed(() => {
    const s = this.state();
    const c = this.counts();
    if (s.kind !== 'ready' || !c) return { all: 'All books: –', physical: 'Physical books: –', ebooks: 'E-books: –' };
    const sharing = (used?: number, limit?: number) =>
      used !== undefined && limit !== undefined ? `shared with ${used} of ${limit} friends` : "sharing couldn't be loaded";
    const storage = s.storage ? `${formatStorage(s.storage)} used` : "storage couldn't be loaded";
    const returns = c.returns > 0 ? ` · ${c.returns} ${c.returns === 1 ? 'return' : 'returns'} to confirm` : '';
    return {
      all: `All books: ${c.total}`,
      physical: `Physical books: ${c.physical} · ${sharing(s.sharing?.physicalUsed, s.sharing?.physicalLimit)}${returns}`,
      ebooks: `E-books: ${c.ebooks} · ${sharing(s.sharing?.ebooksUsed, s.sharing?.ebooksLimit)} · ${storage}`,
    };
  });

  // The meters on the right of the wide format cards (#87): who I share them with, then on
  // e-books how much of my storage my files use. Each an icon, a bar (0-100) and a short
  // figure ("3/10", "34/200 MB"); "–" and an empty bar when it couldn't be loaded. The
  // sentences are in the pills (cardTips).
  readonly cardMeters = computed((): { physical: CardMeter[]; ebooks: CardMeter[] } => {
    const s = this.state();
    const sh = s.kind === 'ready' ? s.sharing : null;
    const st = s.kind === 'ready' ? s.storage : null;
    const sharing = (used?: number, limit?: number): CardMeter =>
      used !== undefined && limit !== undefined
        ? { icon: 'bi-people', figure: `${used}/${limit}`, percent: barPercent(used, limit) }
        : { icon: 'bi-people', figure: '–', percent: 0 };
    const storage: CardMeter = st
      ? { icon: 'bi-hdd', figure: formatStorage(st, true), percent: barPercent(st.usedBytes, st.limitBytes) }
      : { icon: 'bi-hdd', figure: '–', percent: 0 };
    return {
      physical: [sharing(sh?.physicalUsed, sh?.physicalLimit)],
      ebooks: [sharing(sh?.ebooksUsed, sh?.ebooksLimit), storage],
    };
  });

  // The ornament between a card's picture and its number
  readonly divider = '/assets/images/button-logos/ornament.webp';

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
  readonly query = toSignal(this.route.queryParamMap.pipe(map(readShelfQuery)), {
    initialValue: readShelfQuery(this.route.snapshot.queryParamMap),
  });

  readonly sortOptions = SORT_OPTIONS;

  readonly filterDefs = computed((): FilterDef[] => {
    const s = this.state();
    const { genres, formats, statuses, readings } = shelfFilterOptions(s.kind === 'ready' ? s.books : []);
    return [
      { key: 'genre', label: 'Genre', allLabel: 'Any genre', options: genres.map((g) => ({ value: String(g), label: GenreDisplayNames[g] })) },
      { key: 'bookType', label: 'Format', allLabel: 'Any format', options: formats.map((t) => ({ value: String(t), label: BookTypeDisplayNames[t] })) },
      { key: 'status', label: 'Status', allLabel: 'Any status', kind: 'choices', options: statuses.map((st) => ({ value: st, label: SHELF_STATUS_LABELS[st] })) },
      // My own reading state (#137)
      { key: 'reading', label: 'Reading', allLabel: 'Any', kind: 'choices', options: readings.map((r) => ({ value: r, label: readingFilterLabel(r) })) },
    ];
  });

  // The rows to show: the loaded list (newest first) filtered and sorted by the URL
  readonly shownBooks = computed(() => {
    const s = this.state();
    return s.kind === 'ready' ? shownShelfBooks(s.books, this.query()) : [];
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
      queryParams: { q: null, genre: null, bookType: null, format: null, status: null, reading: null, show: null, page: null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  // ---------- Counters: each filters the list, one at a time; again = one step back ----------
  // The first row is the format (#87): All books, Physical books, E-books (?format=).
  // Physical books opens a second row: At home / Lent out set the Filter card's Status,
  // Returns its own ?show=; again = all physical books. Search, Genre and the bar's
  // Format stay as they are.
  private setCounter(format: ShelfFormat | null, status: ShelfStatus | null, show: ShelfShow | null) {
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { format, status, show, page: null },
      queryParamsHandling: 'merge',
    });
  }

  /** A counter at 0 is on (not just nothing matching the search): say so plainly */
  emptyCounterView(): string | null {
    const { format, show, status } = this.query();
    const c = this.counts();
    if (!show && status === 'shelf' && c?.onShelf === 0) return 'None of your books are at home right now.';
    if (!show && status === 'lent' && c?.lent === 0) return "You haven't lent out any books right now.";
    if (show === 'returns' && c?.returns === 0) return 'No returns to confirm right now.';
    if (!show && !status && format === 'physical' && c?.physical === 0) return 'You have no physical books yet.';
    if (!show && !status && format === 'ebook' && c?.ebooks === 0) return 'You have no e-books yet.';
    return null;
  }

  showAll() {
    this.setCounter(null, null, null);
  }

  // The format alone; clicking it again (with nothing under it on) = all books
  showFormat(format: ShelfFormat) {
    const { format: current, status, show } = this.query();
    const on = current === format && !status && !show;
    this.setCounter(on ? null : format, null, null);
  }

  showStatus(status: ShelfStatus) {
    const on = this.query().status === status && !this.query().show;
    this.setCounter('physical', on ? null : status, null);
  }

  showReturns() {
    this.setCounter('physical', null, this.query().show === 'returns' ? null : 'returns');
  }

  // ---------- Requests: answered on the Requests page (#153); the row links there ----------
  /** A book friends have asked for: always on the shelf, as a lent book has reservations instead */
  isRequested(b: MyBook) {
    return !this.isWithdrawn(b) && !this.isLent(b) && this.requestsFor(b).length > 0;
  }

  // The counters that are on, as chips in the filter bar (× = that one off). At home and
  // Lent out are the Filter card's Status, so they have their chip already.
  readonly outsideChips = computed((): OutsideChip[] => {
    const { format, show } = this.query();
    const chips: OutsideChip[] = [];
    if (format) chips.push({ key: 'format', filter: 'Shelf', label: SHELF_FORMAT_LABELS[format] });
    if (show) chips.push({ key: 'show', filter: 'Show', label: 'Returns' });
    return chips;
  });

  // ---------- Extension requests (#149): a line on the row, answered on the Requests page (#153) ----------
  hasExtensionRequest(b: MyBook) {
    return isExtensionToAnswer(b);
  }

  // Shown above the list when an action fails
  readonly actionError = signal<string | null>(null);
  readonly history = signal<HistoryState | null>(null);
  readonly loanDialog = signal<{ book: MyBook; mode: LoanDialogMode } | null>(null);
  readonly lostDialog = signal<MyBook | null>(null);

  retry() {
    this.refresh$.next();
  }

  /** "Paperback", under the author. Genres show in the popup only (#136) */
  bookMeta(b: MyBook): string {
    return BookTypeDisplayNames[b.bookType];
  }

  // ---------- Status ----------
  // E-books aren't lent or lost (#87): no loan actions, their file instead
  isEbook(b: MyBook) {
    return isEbook(b);
  }

  /** "book.epub · 2.4 MB", or "No file yet" */
  fileDetail(b: MyBook): string {
    if (!b.hasEpub || !b.epubFileName) return 'No file yet';
    return b.epubFileSize != null ? `${b.epubFileName} · ${formatFileSize(b.epubFileSize)}` : b.epubFileName;
  }

  /** Opens my own e-book in the in-app reader (#27) */
  read(b: MyBook) {
    openReader(this.router, b);
  }

  isWithdrawn(b: MyBook) {
    return isWithdrawn(b);
  }

  // My own reading state (#137), and how far into an e-book (#179)
  readingLabel(b: MyBook): string {
    return this.readingStateLabel(b.readingState);
  }

  readingStateLabel(state: ReadingStateEnum): string {
    return ReadingStateDisplayNames[state];
  }

  otherReadingStates(b: MyBook): ReadingStateEnum[] {
    return otherReadingStates(b.readingState);
  }

  setReadingState(b: MyBook, state: ReadingStateEnum) {
    this.actionError.set(null);
    this.bookService.setReadingState(b.bookId, state).subscribe({
      next: () => {
        this.toast.success(readingStateSavedMessage(b.title, state), 'book');
        this.refresh$.next();
      },
      error: () => this.actionError.set(`Couldn't save your reading state for "${b.title}".`),
    });
  }

  hasStarted(b: MyBook): boolean {
    return b.readingState !== ReadingStateEnum.NotStarted;
  }

  readingPercent(b: MyBook): string | null {
    return readingPercent(b.readingState, b.readingFraction);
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
