import {
  Component,
  Input,
  Output,
  EventEmitter,
  ChangeDetectionStrategy,
} from '@angular/core';

import { LibraryBook, ILoggedInUser } from '../../../Models/interfaces';
import { BookStatusDisplayNames, BookStatusEnum } from '../../../Helpers/Enums/enum';
import { DEFAULT_PROFILE_PICTURE } from '../../../Helpers/profile-pictures';
import { BOOKMARK_ICONS, keepsOnReadingList, readingPercent } from '../../../Helpers/reading-state';
import { formatStars, ratingCountLabel, starIcons } from '../../../Helpers/ratings';
import { ReadingStateDisplayNames } from '../../../Helpers/Enums/enum';

// A card's status: the words, the theme's nn-tag--… colour and a Bootstrap icon
interface CardStatus {
  text: string;
  cls: string;
  icon: string;
}

const LENT_OUT: CardStatus = { text: 'Lent out', cls: 'nn-tag--checked-out', icon: 'bi-box-arrow-up-right' };

@Component({
  selector: 'app-book-cover-list',
  templateUrl: './book-cover-list.component.html',
  styleUrls: ['./book-cover-list.component.css'],
  standalone: true,
  changeDetection: ChangeDetectionStrategy.Eager,
})
export class BookCoverListComponent {
  @Input() books: LibraryBook[] = [];
  @Input() currentUserId!: string;
  @Input() user: ILoggedInUser | null = null;
  @Input() viewMode: 'grid' | 'list' = 'grid';
  @Input() shelf = false;
  /** How far into an e-book I am, as a thin bar on the cover while Reading (#67). Off in the
   *  Library, on in the Reading list. */
  @Input() showProgress = false;
  @Output() bookRowClicked = new EventEmitter<LibraryBook>();
  @Output() readListToggled = new EventEmitter<LibraryBook>();

  readonly fallbackCover = 'assets/images/book-covers/BrownBook.svg';
  readonly defaultPicture = DEFAULT_PROFILE_PICTURE;
  readonly starIcons = starIcons;

  /** What the stars say to a screen reader: "Rated 4.5 out of 5, 12 ratings" */
  ratingLabel(book: LibraryBook): string {
    return book.ratingCount > 0 && book.averageRating !== null
      ? `Rated ${formatStars(book.averageRating)} out of 5, ${ratingCountLabel(book.ratingCount)}`
      : 'No ratings yet';
  }

  /** On my list; a book I'm reading or have read always is (#64), even before the user is fetched again */
  isInReadList(book: LibraryBook): boolean {
    return this.isKept(book) || (this.user?.readList?.some((item) => +item.bookId === +book.bookId) ?? false);
  }

  /** #64: Reading or Read: it stays on the list, so the ribbon opens the book (its menu changes the state) */
  isKept(book: LibraryBook): boolean {
    return !!this.user && keepsOnReadingList(book.readingState);
  }

  /** The ribbon's icon (#67): an outline off the list, on it my reading state's bookmark */
  ribbonIcon(book: LibraryBook): string {
    return this.isInReadList(book) ? BOOKMARK_ICONS[book.readingState] : 'bi-bookmark';
  }

  /** On hover: on the list, which state it's in */
  ribbonTitle(book: LibraryBook): string {
    if (this.isKept(book)) return `On your reading list: ${ReadingStateDisplayNames[book.readingState]}. Click to change`;
    return this.isInReadList(book)
      ? `On your reading list: ${ReadingStateDisplayNames[book.readingState]}`
      : 'Add to reading list';
  }

  /** For screen readers: what a click does */
  ribbonLabel(book: LibraryBook): string {
    if (this.isKept(book)) return `Reading list: ${ReadingStateDisplayNames[book.readingState]}. Open the book to change it`;
    return (this.isInReadList(book) ? 'Remove from' : 'Add to') + ' reading list';
  }

  // Only flag books that can't be borrowed right now; "Available" is the norm.
  // In the theme's status colours, as on Manage books: only Overdue is red.
  // Shelves and grid show the icon on the cover (the text on hover), the list a tag.
  status(book: LibraryBook): CardStatus | null {
    if (this.isFriendsBook(book)) return this.friendsStatus(book);
    // I lend my own books out rather than someone checking them out
    if (book.isMine && book.bookStatus === BookStatusEnum.CheckedOut) return LENT_OUT;
    switch (book.bookStatus) {
      case BookStatusEnum.Reserved:
        return { text: BookStatusDisplayNames[book.bookStatus], cls: 'nn-tag--reserved', icon: 'bi-hourglass-split' };
      case BookStatusEnum.CheckedOut:
        return { text: BookStatusDisplayNames[book.bookStatus], cls: 'nn-tag--checked-out', icon: 'bi-box-arrow-up-right' };
      case BookStatusEnum.Overdue:
        return { text: BookStatusDisplayNames[book.bookStatus], cls: 'nn-tag--overdue', icon: 'bi-exclamation-lg' };
      default:
        return null;
    }
  }

  private isFriendsBook(book: LibraryBook): boolean {
    return !book.isMine && !!book.ownerName;
  }

  // A friend's book (#85): where I stand with it. Asked and reserved are both
  // "Requested" (the popup tells them apart). Green = mine for now, amber =
  // waiting, brown = someone else has it; their overdue loan is just "Lent out".
  private friendsStatus(book: LibraryBook): CardStatus | null {
    if (book.isCheckedOutByMe) {
      return book.bookStatus === BookStatusEnum.Overdue
        ? { text: 'Overdue', cls: 'nn-tag--overdue', icon: 'bi-exclamation-lg' }
        : { text: 'You have it', cls: 'nn-tag--available', icon: 'bi-check-lg' };
    }
    if (book.myRequestId != null || book.isReservedByMe) {
      return { text: 'Requested', cls: 'nn-tag--reserved', icon: 'bi-hourglass-split' };
    }
    if (book.bookStatus === BookStatusEnum.CheckedOut || book.bookStatus === BookStatusEnum.Overdue) {
      return LENT_OUT;
    }
    return null; // free: nothing to flag
  }


  openBook(book: LibraryBook, event?: Event) {
    if (event instanceof KeyboardEvent) {
      event.preventDefault();
    }
    this.bookRowClicked.emit(book);
  }

  toggleReadList(book: LibraryBook, event: Event) {
    event.stopPropagation(); // don't also open the book
    if (this.isKept(book)) this.bookRowClicked.emit(book); // #64: the popup's menu changes the state
    else this.readListToggled.emit(book);
  }

  /** "42%" while I'm Reading an e-book with a saved place; null otherwise or when it's off */
  progress(book: LibraryBook): string | null {
    return this.showProgress ? readingPercent(book.readingState, book.readingFraction) : null;
  }
}
