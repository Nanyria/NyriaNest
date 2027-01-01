import { Component, ChangeDetectionStrategy, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { Observable, firstValueFrom, forkJoin, map } from 'rxjs';
import { AuthService } from '../../../Services/auth.service';
import { MyBooksService } from '../../../Services/my-books.service';
import { LibraryService } from '../../../Services/library.services';
import { UserActionsService } from '../../../Services/user-actions.service';
import { BorrowRequestsService } from '../../../Services/borrow-requests.service';
import { FriendsService } from '../../../Services/friends.service';
import { ReviewService } from '../../../Services/review.service';
import { BookService } from '../../../Services/book.services';
import { BookPopupService } from '../../../Services/book-popup.service';
import { ToastService } from '../../../Services/toast.service';
import { ConfirmService } from '../../../Services/confirm.service';
import { MyBooksCountsService } from '../../../Services/my-books-counts.service';
import { BorrowRequest, FeedReview, LibraryBook, MyLoan } from '../../../Models/interfaces';
import { ReadingListService } from '../../../Services/reading-list.service';
import { BookTypeDisplayNames, BookTypeEnums, ReadingStateEnum } from '../../../Helpers/Enums/enum';
import { readingPercent, readingStateSavedMessage } from '../../../Helpers/reading-state';
import { ReadingListBook, byRecentlyRead, readingListBooks } from '../../../Helpers/reading-list';
import { formatDay, todayIso } from '../../../Helpers/loan-dates';
import { canRequestExtension, daysLeft, dueText, loanState } from '../../../Helpers/my-loans';
import { joinNames } from '../../../Helpers/my-requests';
import { DEFAULT_PROFILE_PICTURE } from '../../../Helpers/profile-pictures';
import { openReader } from '../../../Helpers/reader';
import { apiResult, bothLoaded, loader, panelKind } from '../../../Helpers/panel-state';
import { highestRated, libraryLinkParams, newArrivals } from '../../../Helpers/library';
import { bookmarkIcon, bookmarkLabel, bookmarkTitle, isBookmarked, isKept } from '../../../Helpers/bookmark';
import { starIcons, workRatingLabel } from '../../../Helpers/ratings';
import { GENRE_CARDS, GenreCard } from '../../../Helpers/genre-styles/genre-cards';
import { HomePanelComponent } from '../home-panel/home-panel.component';
import { UserLinkComponent } from '../../layout/user-link/user-link.component';
import { ExtendLoanDialogComponent } from '../../Users/my-loans/extend-loan-dialog.component';
import { LendRequestDialogComponent } from '../../Users/my-requests/lend-request-dialog.component';
import { GenreCardComponent } from '../../user-library/genre-card/genre-card.component';
import { ScrollStripComponent } from '../../layout/scroll-strip/scroll-strip.component';
import { BookCoverListComponent } from '../../books/book-cover-list/book-cover-list.component';
import { ReviewCardComponent } from '../../books/review-card/review-card.component';
import { FitTextDirective } from '../../layout/fit-text/fit-text.directive';
import { TipDirective } from '../../layout/tip/tip.directive';

// The Home page (#64): a welcome card, then Currently reading and To do, then Find your
// next book, Latest reviews and Recently added. Each panel loads on its own and shows its
// own loading, empty and error state (app-home-panel); the Library's books and my reading
// list are loaded once and shared by the panels that need them.
@Component({
  selector: 'app-home-page',
  standalone: true,
  templateUrl: './home-page.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['./home-page.component.css'],
  imports: [TipDirective, 
    RouterLink,
    HomePanelComponent,
    UserLinkComponent,
    ExtendLoanDialogComponent,
    LendRequestDialogComponent,
    GenreCardComponent,
    ScrollStripComponent,
    BookCoverListComponent,
    ReviewCardComponent,
    FitTextDirective,
  ],
})
export class HomePageComponent {
  private auth = inject(AuthService);
  private myBooks = inject(MyBooksService);
  private library = inject(LibraryService);
  private userActions = inject(UserActionsService);
  private borrowRequests = inject(BorrowRequestsService);
  private friends = inject(FriendsService);
  private reviews = inject(ReviewService);
  private books = inject(BookService);
  private bookPopup = inject(BookPopupService);
  private toast = inject(ToastService);
  private router = inject(Router);
  private confirmDialog = inject(ConfirmService);
  private tabCounts = inject(MyBooksCountsService);
  private readingListActions = inject(ReadingListService);

  constructor() {
    // A change in the popup (a reading state, a request) shows here without a loading flash
    this.bookPopup.changed$.pipe(takeUntilDestroyed()).subscribe(() => {
      this.readingList.refresh();
      this.libraryBooks.refresh();
    });
  }

  // ---------- Loaded once, shared ----------

  /** The Library's books: Find your next book and Recently added */
  readonly libraryBooks = loader(() => this.library.getAllBooks().pipe(map((r) => apiResult(r) ?? [])));

  /** My reading list (an empty list is []): the welcome card's counts and Currently reading */
  readonly readingList = loader(() => this.userActions.getUserFavorites().pipe(map((r) => apiResult(r) ?? [])));

  // ---------- Each panel's own ----------

  /** My own books: the welcome card's My books */
  private readonly ownedBooks = loader(() => this.myBooks.getAll().pipe(map((r) => apiResult(r) ?? [])));

  /** My loans, borrow requests to me and friend requests to me */
  readonly toDo = loader(() =>
    forkJoin({
      loans: this.userActions.getBorrowedBooks().pipe(map((r) => apiResult(r) ?? [])),
      borrowRequests: this.borrowRequests.getIncoming().pipe(map((r) => apiResult(r) ?? [])),
      friendRequests: this.friends.getOverview().pipe(map((r) => apiResult(r).received)),
    }),
  );

  /** The three newest reviews */
  readonly latestReviews = loader(() => this.reviews.getFeed({ sort: 'newest', pageSize: 3 }).pipe(map((r) => apiResult(r).items)));

  // ---------- The welcome card ----------

  readonly user = toSignal(this.auth.getCurrentUser(), { initialValue: null });

  /** "Welcome back, Anna": my first name, or my user name if I have none */
  readonly welcomeName = computed(() => {
    const u = this.user();
    return u?.firstName?.trim() || u?.userName || '';
  });


  /** My books, Reading now and To read (my reading list by state); null while loading or after an error ("–") */
  readonly welcomeCounts = computed(() => {
    const owned = this.ownedBooks.state();
    const list = this.readingList.state();
    // A book just marked as read here no longer counts as Reading, also before the list comes again
    const marked = this.markedRead();
    const inState = (state: ReadingStateEnum) =>
      list.kind === 'ready'
        ? list.value.filter((b) => b.readingState === state && !(state === ReadingStateEnum.Reading && marked.has(String(b.bookId)))).length
        : null;
    return {
      owned: owned.kind === 'ready' ? owned.value.length : null,
      reading: inState(ReadingStateEnum.Reading),
      toRead: inState(ReadingStateEnum.NotStarted),
    };
  });

  // ---------- The panels' states ----------

  readonly currentlyReadingState = computed(() => panelKind(this.currentlyReading(), (books) => !books.length));
  readonly toDoState = computed(() => panelKind(this.toDo.state(), () => this.toDoCount() === 0));
  readonly nextBookState = computed(() => panelKind(this.libraryBooks.state(), (books) => !books.length));
  readonly latestReviewsState = computed(() => panelKind(this.latestReviews.state(), (items) => !items.length));
  readonly recentlyAddedState = computed(() => panelKind(this.libraryBooks.state(), (books) => !books.length));

  // ---------- Currently reading ----------

  /** Marked as read here since the page loaded: gone at once, before the list comes again */
  private readonly markedRead = signal<ReadonlySet<string>>(new Set());
  readonly fallbackCover = 'assets/images/book-covers/BrownBook.svg';

  /** Being marked as read: its button waits */
  readonly saving = signal<ReadonlySet<string>>(new Set());

  /** The Reading books on my reading list, most recently read first (from the Library's list,
   *  so each has its cover, owner, loan and whether I may open it in the reader) */
  readonly currentlyReading = computed(() =>
    bothLoaded(this.libraryBooks.state(), this.readingList.state(), (library, list) =>
      byRecentlyRead(readingListBooks(library, list)).filter(
        (b) => b.readingState === ReadingStateEnum.Reading && !this.markedRead().has(String(b.bookId)),
      ),
    ),
  );

  /** The first book big, up to two more small */
  readonly featured = computed(() => {
    const s = this.currentlyReading();
    return s.kind === 'ready' ? (s.value[0] ?? null) : null;
  });
  readonly alsoReading = computed(() => {
    const s = this.currentlyReading();
    return s.kind === 'ready' ? s.value.slice(1, 3) : [];
  });

  retryCurrentlyReading(): void {
    if (this.libraryBooks.state().kind === 'error') this.libraryBooks.reload();
    if (this.readingList.state().kind === 'error') this.readingList.reload();
  }

  /** How far into the e-book, e.g. "42%"; null when no place is saved */
  progress(b: ReadingListBook): string | null {
    return readingPercent(b.readingState, b.readingFraction);
  }

  /** The day my loan of it is due; null when it isn't a loan */
  loanDue(b: ReadingListBook): string | null {
    return b.isCheckedOutByMe && b.expectedBackDate ? formatDay(b.expectedBackDate) : null;
  }

  /** Which copy it is, after the author */
  copyLabel(b: ReadingListBook): string {
    if (b.bookType === BookTypeEnums.EBook) return 'E-book';
    if (b.isMine) return 'Your copy';
    return b.ownerName ? `${b.ownerName}'s copy` : 'Library copy';
  }

  openBook(b: LibraryBook): void {
    this.bookPopup.open(b);
  }

  continueReading(b: ReadingListBook): void {
    openReader(this.router, b);
  }

  /** A book I can't open in the reader (a physical one): done with it straight from here */
  async markAsRead(b: ReadingListBook): Promise<void> {
    const id = String(b.bookId);
    if (this.saving().has(id)) return;
    this.saving.update((s) => new Set(s).add(id));
    try {
      await firstValueFrom(this.books.setReadingState(b.bookId, ReadingStateEnum.Read));
      this.markedRead.update((s) => new Set(s).add(id));
      this.toast.success(readingStateSavedMessage(b.title, ReadingStateEnum.Read), 'book');
      this.readingList.refresh();
    } catch {
      this.toast.error(`Couldn't save your reading state for "${b.title}".`);
    } finally {
      this.saving.update((s) => {
        const next = new Set(s);
        next.delete(id);
        return next;
      });
    }
  }

  // ---------- To do ----------

  readonly defaultPicture = DEFAULT_PROFILE_PICTURE;

  /** What waits for me: loans overdue or due soon (as My loans counts them, soonest first),
   *  borrow requests to answer and friend requests; null until loaded */
  readonly toDoItems = computed(() => {
    const s = this.toDo.state();
    if (s.kind !== 'ready') return null;
    const today = todayIso();
    const loans = s.value.loans
      .filter((l) => ['overdue', 'dueSoon'].includes(loanState(l, today)))
      .sort((a, b) => daysLeft(a, today) - daysLeft(b, today));
    return { loans, borrowRequests: s.value.borrowRequests, friendRequests: s.value.friendRequests };
  });

  /** The badge on the title */
  readonly toDoCount = computed(() => {
    const t = this.toDoItems();
    return t ? t.loans.length + t.borrowRequests.length + t.friendRequests.length : 0;
  });

  isOverdue(loan: MyLoan): boolean {
    return loanState(loan) === 'overdue';
  }

  /** "Loan 2 days overdue", "Loan due tomorrow" */
  loanText(loan: MyLoan): string {
    return `Loan ${dueText(loan)}`;
  }

  /** Extend: only a friend's book, and only while I haven't asked already (#149) */
  canExtend(loan: MyLoan): boolean {
    return canRequestExtension(loan) && !loan.requestedDueDate;
  }

  readonly formatDay = formatDay;
  readonly canRequestExtension = canRequestExtension;

  /** The extension dialog is open for this loan */
  readonly extending = signal<MyLoan | null>(null);

  onExtendClosed(requested: string | null): void {
    const loan = this.extending();
    this.extending.set(null);
    if (!requested || !loan) return;
    this.toast.success(`Requested an extension from ${loan.ownerUserName} until ${formatDay(requested)}.`);
    this.toDo.refresh();
  }

  /** The request being answered: its buttons wait */
  readonly answering = signal<number | null>(null);
  /** The lend dialog is open for this request: I pick the due date (#133) */
  readonly lending = signal<BorrowRequest | null>(null);

  /** The lend dialog says who else asked for the book: they keep waiting */
  othersText(r: BorrowRequest): string {
    const others = (this.toDoItems()?.borrowRequests ?? [])
      .filter((o) => o.bookId === r.bookId && o.id !== r.id)
      .map((o) => o.borrowerUserName);
    return others.length
      ? `${joinNames(others)} ${others.length === 1 ? 'keeps' : 'keep'} waiting; when it's back you choose again.`
      : '';
  }

  async onLendClosed(dueDate: string | null): Promise<void> {
    const r = this.lending();
    this.lending.set(null);
    if (!r || !dueDate) return;
    await this.answer(r, this.borrowRequests.accept(r.id, dueDate), {
      done: `"${r.bookTitle}" is lent to ${r.borrowerUserName}.`,
      icon: 'box-arrow-up-right',
      failure: `Couldn't lend "${r.bookTitle}" to ${r.borrowerUserName}.`,
    });
  }

  async decline(r: BorrowRequest): Promise<void> {
    const confirmed = await this.confirmDialog.confirm({
      title: `Decline ${r.borrowerUserName}'s request?`,
      message: `${r.borrowerUserName} is told you won't lend them "${r.bookTitle}" this time. They can ask again later.`,
      confirmLabel: 'Decline',
      danger: true,
    });
    if (!confirmed) return;
    await this.answer(r, this.borrowRequests.decline(r.id), {
      done: `You declined ${r.borrowerUserName}'s request for "${r.bookTitle}".`,
      icon: 'x-circle',
      failure: `Couldn't decline ${r.borrowerUserName}'s request for "${r.bookTitle}".`,
    });
  }

  // As on My requests: a toast says how it went; the panel loads again either way (if it failed
  // because something changed meanwhile, it shows that), and so do the My books tabs' counts
  private async answer(r: BorrowRequest, call: Observable<unknown>, text: { done: string; icon: string; failure: string }) {
    this.answering.set(r.id);
    try {
      await firstValueFrom(call);
      this.toast.success(text.done, text.icon);
    } catch (err: any) {
      const reason: string | undefined = err?.error?.errorMessages?.[0];
      this.toast.error(reason ? `${text.failure} ${reason}` : text.failure);
    } finally {
      this.answering.set(null);
      this.tabCounts.refresh();
      this.toDo.refresh();
    }
  }

  // ---------- Find your next book ----------

  readonly genreCards = GENRE_CARDS;

  /** Links into the Library as it reads its URL: a genre, every genre, the top rated */
  genreLink(card: GenreCard) {
    return libraryLinkParams({ genre: card.value });
  }
  readonly topRatedLink = libraryLinkParams({ sort: 'rating', showAll: true });

  /** The Library's Reader favorites: the highest rated books */
  readonly popularBooks = computed(() => {
    const s = this.libraryBooks.state();
    return s.kind === 'ready' ? highestRated(s.value) : [];
  });

  /** The bookmark on a cover: the reading list changes, so the counts and Currently reading load again */
  async toggleReadingList(book: LibraryBook): Promise<void> {
    if (await this.readingListActions.toggle(book, this.user())) this.readingList.refresh();
  }

  // ---------- Latest reviews ----------

  readonly latestReviewItems = computed(() => {
    const s = this.latestReviews.state();
    return s.kind === 'ready' ? s.value : [];
  });

  /** A review opens in its book's popup, at the review (as on Discover > Reviews) */
  openReview(review: FeedReview): void {
    this.bookPopup.openById(review.bookId, review.id);
  }

  // ---------- Recently added ----------

  /** The Library's six newest books (its New arrivals) */
  readonly recentBooks = computed(() => {
    const s = this.libraryBooks.state();
    return s.kind === 'ready' ? newArrivals(s.value).slice(0, 6) : [];
  });
  readonly newestLink = libraryLinkParams({ sort: 'newest', showAll: true });

  /** "Author · E-book", "Author · Hardcover"; just the author when the format isn't given */
  metaLine(b: LibraryBook): string {
    return b.bookType === BookTypeEnums.Undefined ? b.author : `${b.author} · ${BookTypeDisplayNames[b.bookType]}`;
  }

  /** The work's average in half stars, as under the covers; empty stars when no one has rated it */
  stars(b: LibraryBook): string[] {
    return starIcons(b.ratingCount > 0 ? b.averageRating : null);
  }
  ratingLabel(b: LibraryBook): string {
    return workRatingLabel(b.ratingCount, b.averageRating);
  }

  // The bookmark, as the covers' ribbon (Helpers/bookmark.ts)
  isBookmarked(b: LibraryBook): boolean {
    return isBookmarked(b, this.user());
  }
  isKept(b: LibraryBook): boolean {
    return isKept(b, this.user());
  }
  bookmarkIcon(b: LibraryBook): string {
    return bookmarkIcon(b, this.user());
  }
  bookmarkTitle(b: LibraryBook): string {
    return bookmarkTitle(b, this.user());
  }
  bookmarkLabel(b: LibraryBook): string {
    return bookmarkLabel(b, this.user());
  }

  /** Reading or Read: opens the book (the popup changes the state); otherwise adds or removes it */
  bookmarkClicked(b: LibraryBook): void {
    if (isKept(b, this.user())) this.openBook(b);
    else this.toggleReadingList(b);
  }
}
