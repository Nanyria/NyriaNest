import { Component, ChangeDetectionStrategy, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom, forkJoin, map } from 'rxjs';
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
import { BookTypeEnums, ReadingStateEnum } from '../../../Helpers/Enums/enum';
import { BOOKMARK_ICONS, readingPercent, readingStateSavedMessage } from '../../../Helpers/reading-state';
import { ReadingListBook, byRecentlyRead, readingListBooks } from '../../../Helpers/reading-list';
import { formatDay } from '../../../Helpers/loan-dates';
import { openReader } from '../../../Helpers/reader';
import { apiResult, bothLoaded, loader, panelKind } from '../../../Helpers/panel-state';
import { HomePanelComponent } from '../home-panel/home-panel.component';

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
  imports: [RouterLink, HomePanelComponent],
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

  /** My own books: the welcome card's Owned books */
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

  readonly readingIcon = BOOKMARK_ICONS[ReadingStateEnum.Reading];
  readonly toReadIcon = BOOKMARK_ICONS[ReadingStateEnum.NotStarted];

  /** Owned books, Reading now and To read (my reading list by state); null while loading or after an error ("–") */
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
  readonly toDoState = computed(() =>
    panelKind(this.toDo.state(), (t) => !t.loans.length && !t.borrowRequests.length && !t.friendRequests.length),
  );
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

  openBook(b: ReadingListBook): void {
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
}
