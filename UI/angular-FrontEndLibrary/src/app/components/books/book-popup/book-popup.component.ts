import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { Router } from '@angular/router';
import { Observable, finalize, firstValueFrom } from 'rxjs';
import { BookReview, ILoggedInUser, LibraryBook, MyBook } from '../../../Models/interfaces';
import { BookStatusEnum, BookTypeEnums, ReadingStateDisplayNames, ReadingStateEnum, isAvailable } from '../../../Helpers/Enums/enum';
import { BOOKMARK_ICONS, readingStateSavedMessage } from '../../../Helpers/reading-state';
import { formatDay } from '../../../Helpers/loan-dates';
import { openReader } from '../../../Helpers/reader';
import { halfStarsLabel } from '../../../Helpers/ratings';
import { ReviewService } from '../../../Services/review.service';
import { BookService } from '../../../Services/book.services';
import { MyBooksService } from '../../../Services/my-books.service';
import { BorrowRequestsService } from '../../../Services/borrow-requests.service';
import { UserActionsService } from '../../../Services/user-actions.service';
import { WithdrawRequestService } from '../../../Services/withdraw-request.service';
import { ReadingListService, isOnReadingList } from '../../../Services/reading-list.service';
import { ToastService } from '../../../Services/toast.service';
import { AuthService } from '../../../Services/auth.service';
import { ConfirmService } from '../../../Services/confirm.service';
import {
  BookAction,
  BookDetailsDialogComponent,
  BookMenuItem,
  BookStatusLine,
  ReviewRating,
  ReviewWords,
} from '../book-details-dialog/book-details-dialog.component';

// A book's popup with everything it can do, for any page with books on it: the
// Library and the Reading list (#85 10g; moved out of the Library page unchanged).
// The page says which book is open and who's logged in; this works out the actions
// and the status line by format and owner, loads the reviews, and does the actions.
// After a request, a withdraw, a new reading state (#137) or a review (#187) it says "changed": the page
// reloads its books (the server works out myRequestId, isReservedByMe and readingState)
// and hands back the fresh copy.
const READING_STATES = [ReadingStateEnum.NotStarted, ReadingStateEnum.Reading, ReadingStateEnum.Read];

@Component({
  selector: 'app-book-popup',
  standalone: true,
  template: `
    <app-book-details-dialog
      [book]="book()"
      [actions]="actions()"
      [status]="status()"
      [reviews]="reviews()"
      [readingState]="readingState()"
      [me]="user()?.userId ?? null"
      [savingReview]="savingReview()"
      (closed)="closed.emit()"
      (rate)="rate($event)"
      (saveWords)="saveWords($event)"
      (deleteReview)="deleteReview($event)"
    />
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [BookDetailsDialogComponent],
})
export class BookPopupComponent {
  private router = inject(Router);
  private reviewService = inject(ReviewService);
  private books = inject(BookService);
  private myBooks = inject(MyBooksService);
  private borrowRequests = inject(BorrowRequestsService);
  private userActions = inject(UserActionsService);
  private withdrawRequests = inject(WithdrawRequestService);
  private readingList = inject(ReadingListService);
  private toast = inject(ToastService);
  private auth = inject(AuthService);
  private confirm = inject(ConfirmService);

  /** The open book; null = closed */
  readonly book = input<LibraryBook | null>(null);
  readonly user = input<ILoggedInUser | null>(null);
  readonly closed = output<void>();
  /** A request or withdraw went through: reload the books and pass the fresh copy back */
  readonly changed = output<void>();

  readonly reviews = signal<BookReview[] | null>(null); // null while loading
  readonly savingReview = signal(false);
  private readonly ownBookLoan = signal<MyBook | null>(null); // my own book, with its loan

  // Load what the list doesn't carry when a book opens, not when its fresh copy comes in
  private loadedFor: string | null = null;

  constructor() {
    effect(() => {
      const book = this.book();
      const id = book?.bookId ?? null;
      if (id === this.loadedFor) return;
      this.loadedFor = id;
      this.reviews.set(null);
      this.ownBookLoan.set(null);
      this.savedState.set(null);
      if (book) untracked(() => this.loadDetails(book));
    });
  }

  // The list carries most of what the popup shows; reviews are fetched, and for
  // my own physical book who it's lent to
  private loadDetails(book: LibraryBook) {
    const bookId = book.bookId;
    if (book.isMine && book.bookType !== BookTypeEnums.EBook) {
      this.myBooks.get(+bookId).subscribe({
        // Ignore a late answer for a book that's no longer open; on failure the
        // status line keeps what the list says
        next: (response) => {
          if (this.book()?.bookId === bookId && response.isSuccess) this.ownBookLoan.set(response.result);
        },
        error: () => {},
      });
    }
    this.loadReviews(bookId);
  }

  private loadReviews(bookId: string) {
    this.reviewService.getBookReviews(bookId).subscribe({
      // Ignore a late answer for a book that's no longer open
      next: (response) => {
        if (this.book()?.bookId === bookId) this.reviews.set(response.result ?? []);
      },
      error: () => {
        if (this.book()?.bookId === bookId) this.reviews.set([]);
      },
    });
  }

  // ---------- The actions under the cover, by format and owner ----------
  readonly actions = computed((): BookAction[] => {
    const book = this.book();
    if (!book) return [];
    const user = this.user();
    const readList = this.bookmarkAction(book, user);

    // The API says who may read in the app (#27) and who may download (#87): everyone who can
    // see an e-book with a file reads it; only the owner, and admins for the shared library, download.
    const file: BookAction[] = [
      ...(book.canRead ? [{ label: 'Read', icon: 'bi-book', action: () => this.read(book) }] : []),
      ...(book.canDownload ? [{ label: 'Download', icon: 'bi-download', action: () => this.downloadEpub(book) }] : []),
    ];
    if (book.isMine) {
      return [
        ...file,
        { label: 'Manage in My owned books', icon: 'bi-bookshelf', action: () => this.manageOwnBook(book) },
        { label: 'Edit', icon: 'bi-pencil', action: () => this.editOwnBook(book) },
        readList,
      ];
    }
    if (book.bookType === BookTypeEnums.EBook) return [...file, readList];
    // A friend's physical book (#85) gets one lending action for where I stand with it
    if (book.ownerName) {
      const lending = this.friendsBookAction(book);
      return lending ? [lending, readList] : [readList];
    }
    return [readList];
  });

  // A friend's physical book (#85), by where I stand with it. To the friend it's
  // always a request: free or lent, the owner chooses between everyone who asked
  // (a lent book's reservations all become requests when it's back). The API
  // still has two kinds, so requestBook/withdrawRequest pick the endpoint.
  // A book I have is returned from My loans, where I report it.
  private friendsBookAction(book: LibraryBook): BookAction | null {
    if (book.isCheckedOutByMe) {
      return { label: 'Open My loans', icon: 'bi-journal-bookmark', action: () => this.goTo(['/my/loans']) };
    }
    if (hasRequested(book)) {
      return { label: 'Withdraw request', icon: 'bi-x-circle', action: () => this.withdrawRequest(book) };
    }
    if (isLent(book) || isAvailable(book.bookStatus)) {
      return { label: 'Request', icon: 'bi-send', action: () => this.requestBook(book) };
    }
    return null; // e.g. Lost or Removed: nothing to ask for
  }

  // ---------- The status line: can I get it? ----------
  // By format first: e-books are read or downloaded, physical books lent.
  // Physical books are my own, or friends' who share with me (#85).
  readonly status = computed((): BookStatusLine | null => {
    const book = this.book();
    if (!book) return null;
    if (book.bookType === BookTypeEnums.EBook) {
      // The Read button says enough; only say why it's missing (#87, #27)
      if (!book.hasEpub) return { text: 'No file yet', tone: 'muted' };
      if (book.canRead || book.canDownload) return null;
      return this.user() ? null : { text: 'Log in to read it', tone: 'muted' };
    }
    const overdue = book.bookStatus === BookStatusEnum.Overdue;
    const lent = book.bookStatus === BookStatusEnum.CheckedOut || overdue;
    if (book.isMine) {
      // Who has it comes from api/my/books; until it's in (or if it fails), the list's status
      const own = this.ownBookLoan();
      const loan = own?.bookId === +book.bookId ? own : null;
      if (loan) {
        if (!loan.lentTo) return { text: 'On your shelf', tone: 'ok' };
        return {
          text: `Lent to ${loan.lentTo}`,
          detail: `since ${formatDay(loan.lentOn)} · ${overdue ? 'was due' : 'due'} ${formatDay(loan.dueDate)}`,
          tone: 'out',
        };
      }
      return lent ? { text: 'Lent out', tone: 'out' } : { text: 'On your shelf', tone: 'ok' };
    }
    if (book.ownerName) return friendsBookStatus(book, book.ownerName, lent, overdue);
    return lent ? { text: 'Checked out', tone: 'out' } : { text: 'Available', tone: 'ok' };
  });

  // ---------- The bookmark: the reading list and my reading state (#67) ----------
  // Visitors get the plain toggle. Logged in, it opens a menu: To read / Reading / Read, which
  // also bookmark the book, and Remove from reading list, which keeps the state. While the
  // book is on the list, its icon shows the state.
  private bookmarkAction(book: LibraryBook, user: ILoggedInUser | null): BookAction {
    const onList = isOnReadingList(user, book.bookId);
    const state = this.readingState();
    if (!user || state === null) {
      return {
        label: onList ? 'Remove from reading list' : 'Add to reading list',
        icon: onList ? 'bi-bookmark-fill' : 'bi-bookmark',
        pressed: onList,
        action: () => this.readingList.toggle(book, user),
      };
    }
    const menu: BookMenuItem[] = READING_STATES.map((s) => ({
      label: ReadingStateDisplayNames[s],
      icon: BOOKMARK_ICONS[s],
      checked: onList && state === s,
      action: () => this.pickReadingState(book, s),
    }));
    if (onList) {
      menu.push({
        label: 'Remove from reading list',
        icon: 'bi-bookmark-x',
        danger: true,
        action: () => this.readingList.toggle(book, user),
      });
    }
    return {
      label: onList ? `Reading list: ${ReadingStateDisplayNames[state]}` : 'Add to reading list',
      icon: onList ? BOOKMARK_ICONS[state] : 'bi-bookmark',
      pressed: onList,
      action: () => {},
      menu,
    };
  }

  /** A state from the bookmark's menu: bookmarks the book if it isn't yet, then sets the state; one toast */
  private async pickReadingState(book: LibraryBook, state: ReadingStateEnum) {
    const user = this.user();
    const onList = isOnReadingList(user, book.bookId);
    if (onList && state === this.readingState()) return;
    if (!onList && !(await this.readingList.toggle(book, user, { quiet: true }))) return;
    if (state !== this.readingState() && !(await this.saveReadingState(book, state))) return;
    this.toast.success(
      onList
        ? readingStateSavedMessage(book.title, state)
        : `Added "${book.title}" to your reading list as ${ReadingStateDisplayNames[state]}.`,
      onList ? 'book' : 'bookmark-plus',
    );
  }

  // ---------- My reading state (#137) ----------
  // What I just saved shows at once; the fresh copy from "changed" then carries it too
  private readonly savedState = signal<{ bookId: string; state: ReadingStateEnum } | null>(null);

  /** null hides the control: visitors have no state */
  readonly readingState = computed((): ReadingStateEnum | null => {
    const book = this.book();
    if (!book || !this.user()) return null;
    const saved = this.savedState();
    return saved?.bookId === book.bookId ? saved.state : book.readingState;
  });

  /** true if it was saved; says so itself only when it fails */
  private async saveReadingState(book: LibraryBook, state: ReadingStateEnum): Promise<boolean> {
    try {
      await firstValueFrom(this.books.setReadingState(book.bookId, state));
    } catch {
      this.toast.error(`Couldn't save your reading state for "${book.title}".`);
      return false;
    }
    this.savedState.set({ bookId: book.bookId, state });
    this.changed.emit();
    return true;
  }

  // ---------- My reviews (#187) ----------
  // A click on the stars saves at once: a new review, or the new rating on mine (its words
  // stay). Afterwards the reviews reload and "changed" brings the work's new average.

  rate({ review, rating }: ReviewRating) {
    const book = this.book();
    if (!book) return;
    const body = { rating, reviewHeader: review?.reviewHeader ?? null, reviewText: review?.reviewText ?? null };
    this.writeReview(
      book,
      review ? this.reviewService.editReview(review.id, body) : this.reviewService.createReview(book.bookId, body),
      `You gave "${book.title}" ${halfStarsLabel(rating)}.`,
      'star-fill',
      "Your rating couldn't be saved.",
    );
  }

  saveWords({ review, reviewHeader, reviewText }: ReviewWords) {
    const book = this.book();
    if (!book || review.rating === null) return; // stars are required; the form says so
    this.writeReview(
      book,
      this.reviewService.editReview(review.id, {
        rating: review.rating,
        reviewHeader: reviewHeader.trim() || null,
        reviewText: reviewText.trim() || null,
      }),
      `Your review of "${book.title}" is saved.`,
      'chat-left-text',
      "Your review couldn't be saved.",
    );
  }

  async deleteReview(review: BookReview) {
    const book = this.book();
    if (!book) return;
    const confirmed = await this.confirm.confirm({
      title: `Delete your review of "${book.title}"?`,
      message: review.rating !== null ? 'Your rating goes too.' : undefined,
      confirmLabel: 'Delete review',
      danger: true,
      icon: 'trash3',
    });
    if (!confirmed || this.book()?.bookId !== book.bookId) return;
    this.writeReview(
      book,
      this.reviewService.deleteReview(review.id),
      `Your review of "${book.title}" is deleted.`,
      'trash3',
      "Your review couldn't be deleted.",
    );
  }

  // One save at a time, so a double click can't post two reviews
  private writeReview(book: LibraryBook, action: Observable<unknown>, success: string, icon: string, failure: string) {
    if (this.savingReview()) return;
    this.savingReview.set(true);
    this.runAction(
      action.pipe(finalize(() => this.savingReview.set(false))),
      { message: success, icon },
      failure,
      () => this.loadReviews(book.bookId),
    );
  }

  // ---------- Doing them ----------

  // Leaving for another page closes the popup first
  private goTo(commands: unknown[], queryParams?: Record<string, string>) {
    this.closed.emit();
    this.router.navigate(commands, { queryParams });
  }

  private read(book: LibraryBook) {
    this.closed.emit();
    openReader(this.router, book);
  }

  // Lending, history and editing live on My owned books; its search finds the book
  private manageOwnBook(book: LibraryBook) {
    this.goTo(['/my/owned-books'], { q: book.title });
  }

  private editOwnBook(book: LibraryBook) {
    this.goTo(['/my/owned-books', book.bookId, 'edit']);
  }

  // Fetch the file, then hand it to the browser as a download named after the book
  private downloadEpub(book: LibraryBook) {
    this.books.downloadEpub(book.bookId).subscribe({
      next: (file) => {
        const url = URL.createObjectURL(file);
        const link = document.createElement('a');
        link.href = url;
        link.download = `${book.title.replace(/[\\/:*?"<>|]+/g, '').trim() || 'book'}.epub`;
        link.click();
        // Give the browser a moment to start the download before freeing the file
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      },
      error: (err) => {
        this.toast.error(
          err?.status === 404
            ? `The file for "${book.title}" is missing.`
            : err?.status === 401
              ? 'Log in to download e-books.'
              : `Couldn't download "${book.title}".`,
        );
      },
    });
  }

  // Requesting is one click; withdrawing asks first.
  // A free book gets a borrow request, a lent one a reservation (the API's rule).
  private requestBook(book: LibraryBook) {
    const lent = isLent(book);
    this.runAction(
      lent ? this.userActions.reserveBook(book.bookId) : this.borrowRequests.create(book.bookId),
      {
        message: lent
          ? `You asked for "${book.title}". ${book.ownerName} chooses when it's back.`
          : `You asked ${book.ownerName} to lend you "${book.title}".`,
        icon: 'send',
      },
      `Couldn't request "${book.title}".`,
    );
  }

  // Asks first and says how it went (the same as on the Requests page)
  private async withdrawRequest(book: LibraryBook) {
    const withdrawn = await this.withdrawRequests.withdraw({
      title: book.title,
      owner: book.ownerName,
      requestId: book.myRequestId,
      bookId: book.bookId,
    });
    if (withdrawn) this.changed.emit();
  }

  // Runs a book action and says how it went in a toast. The server's own
  // explanation (e.g. why a book can't be borrowed) follows the failure text.
  // after: what else to fetch; by default the logged-in user (their loans and requests)
  private runAction(
    action: Observable<unknown>,
    success: { message: string; icon: string },
    failure: string,
    after: () => void = () => this.auth.refreshCurrentUser(),
  ) {
    action.subscribe({
      next: () => {
        this.toast.success(success.message, success.icon);
        after();
        this.changed.emit();
      },
      error: (err) => {
        const reason: string | undefined = err?.error?.errorMessages?.[0];
        this.toast.error(reason ? `${failure} ${reason}` : failure);
      },
    });
  }
}

// An open request (free book) or a reservation (lent book): both are "Requested"
function hasRequested(book: LibraryBook): boolean {
  return book.myRequestId != null || book.isReservedByMe;
}

function isLent(book: LibraryBook): boolean {
  return book.bookStatus === BookStatusEnum.CheckedOut || book.bookStatus === BookStatusEnum.Overdue;
}

// A friend's physical book (#85): the same order as friendsBookAction
function friendsBookStatus(book: LibraryBook, owner: string, lent: boolean, overdue: boolean): BookStatusLine {
  if (book.isCheckedOutByMe) {
    return {
      text: 'You have it',
      detail: `${overdue ? 'was due' : 'due'} ${formatDay(book.expectedBackDate)} · return it from My loans`,
      tone: overdue ? 'out' : 'ok',
    };
  }
  if (book.myRequestId != null) {
    return { text: 'Requested', detail: `waiting for ${owner} to answer`, tone: 'muted' };
  }
  // No place in line: when it's back, the owner chooses between everyone who asked
  if (book.isReservedByMe) {
    return {
      text: 'Requested',
      detail: `lent out, expected back ${formatDay(book.expectedBackDate)} · ${owner} chooses when it's back`,
      tone: 'muted',
    };
  }
  if (lent) {
    const waiting = book.reservationCount;
    return {
      text: 'Lent out',
      detail: `expected back ${formatDay(book.expectedBackDate)}${waiting > 0 ? ` · ${waiting} waiting` : ''}`,
      tone: 'out',
    };
  }
  return { text: 'Available', detail: `ask ${owner} to borrow it`, tone: 'ok' };
}
