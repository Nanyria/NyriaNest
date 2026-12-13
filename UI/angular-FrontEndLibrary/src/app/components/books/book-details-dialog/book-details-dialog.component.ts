import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  afterRenderEffect,
  computed,
  effect,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { UserLinkComponent } from '../../layout/user-link/user-link.component';
import { MenuDirective } from '../../layout/menu/menu.directive';
import { StarRatingComponent } from '../star-rating/star-rating.component';
import { ScrollAreaComponent } from '../../layout/scroll-area/scroll-area.component';
import { BookReview, LibraryBook } from '../../../Models/interfaces';
import {
  BookTypeDisplayNames,
  BookTypeEnums,
  genreNames,
  LanguageDisplayNames,
  LanguageEnums,
  ReadingStateEnum,
} from '../../../Helpers/Enums/enum';
import { DEFAULT_PROFILE_PICTURE } from '../../../Helpers/profile-pictures';
import { formatMoment } from '../../../Helpers/loan-dates';
import { readingPercent } from '../../../Helpers/reading-state';
import { formatStars, halfStarsLabel, ratingCountLabel, starIcons } from '../../../Helpers/ratings';

/** An icon button under the cover; the label is its hover text and accessible name */
export interface BookAction {
  label: string;
  icon: string; // Bootstrap icon, e.g. 'bi-bookmark'
  action: () => void;
  disabled?: boolean;
  pressed?: boolean; // for toggles, e.g. in the reading list
  /** Opens a menu of choices instead of doing action, e.g. the bookmark's reading states (#67) */
  menu?: BookMenuItem[];
}

/** A choice in an action's menu; checked = the current one */
export interface BookMenuItem {
  label: string;
  icon: string;
  action: () => void;
  checked?: boolean;
  danger?: boolean;
}

/** Can I get this book? In words, e.g. "On your shelf" or "No file yet" */
export interface BookStatusLine {
  text: string;
  detail?: string;
  tone: 'ok' | 'out' | 'muted';
}

/** A rating picked in the popup (#187): review null = a new review */
export interface ReviewRating {
  review: BookReview | null;
  rating: number;
}

/** My heading and text, saved on my review */
export interface ReviewWords {
  review: BookReview;
  reviewHeader: string;
  reviewText: string;
}

const REVIEWS_SHOWN = 3;

// The Library's book popup. Shows what the page hands it; the page decides the
// actions and status by format and owner. A native <dialog> with showModal():
// focus stays inside and Esc closes it without extra code.
@Component({
  selector: 'app-book-details-dialog',
  standalone: true,
  templateUrl: './book-details-dialog.component.html',
  styleUrls: ['./book-details-dialog.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [UserLinkComponent, MenuDirective, StarRatingComponent, ScrollAreaComponent],
})
export class BookDetailsDialogComponent {
  /** The book to show; null closes the dialog */
  readonly book = input<LibraryBook | null>(null);
  readonly actions = input<BookAction[]>([]);
  readonly status = input<BookStatusLine | null>(null);
  /** null while loading */
  readonly reviews = input<BookReview[] | null>(null);
  /** My reading state (#137), for how far in; null for visitors. It's set from the bookmark's menu (#67). */
  readonly readingState = input<ReadingStateEnum | null>(null);
  /** My user ID, to find my review (#187); null for visitors, who can't rate */
  readonly me = input<string | null>(null);
  /** A review is being saved: the stars wait */
  readonly savingReview = input(false);
  readonly closed = output<void>();
  readonly rate = output<ReviewRating>();
  readonly saveWords = output<ReviewWords>();
  readonly deleteReview = output<BookReview>();

  /** How far into the e-book (#67): "42%" while Reading with a saved place; follows the state
   *  set here, so marking it Read hides it at once */
  readonly progress = computed(() => {
    const state = this.readingState();
    const b = this.book();
    return state === null || !b ? null : readingPercent(state, b.readingFraction);
  });

  private dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  readonly allReviewsShown = signal(false);
  readonly fallbackCover = 'assets/images/book-covers/BrownBook.svg';
  readonly defaultPicture = DEFAULT_PROFILE_PICTURE;
  readonly formatStars = formatStars;
  readonly ratingCountLabel = ratingCountLabel;
  readonly starIcons = starIcons;
  readonly halfStarsLabel = halfStarsLabel;

  /** The form for my heading and text is open */
  readonly editingWords = signal(false);
  /** "Add another review" (a reread): empty stars that post a new review */
  readonly reviewingAgain = signal(false);

  readonly meta = computed(() => {
    const b = this.book();
    if (!b) return [];
    return [
      ...genreNames(b.genres),
      BookTypeDisplayNames[b.bookType],
      b.publicationYear ? String(b.publicationYear) : '',
      b.language !== LanguageEnums.Undefined ? LanguageDisplayNames[b.language] : '',
    ].filter(Boolean);
  });

  readonly formatIcon = computed(() => {
    switch (this.book()?.bookType) {
      case BookTypeEnums.EBook: return 'bi-tablet';
      case BookTypeEnums.Audiobook: return 'bi-headphones';
      default: return 'bi-book';
    }
  });

  /** My newest review of the work (the list is newest first); older ones stay in the list */
  readonly myReview = computed(() => {
    const me = this.me();
    return me ? (this.reviews() ?? []).find((r) => r.userId === me) ?? null : null;
  });

  readonly otherReviews = computed(() => (this.reviews() ?? []).filter((r) => r !== this.myReview()));

  readonly shownReviews = computed(() => {
    const all = this.otherReviews();
    return this.allReviewsShown() ? all : all.slice(0, REVIEWS_SHOWN);
  });

  readonly hiddenReviewCount = computed(
    () => this.otherReviews().length - this.shownReviews().length,
  );

  constructor() {
    afterRenderEffect(() => {
      const open = this.book() !== null;
      const dialog = this.dialog().nativeElement;
      if (open && !dialog.open) {
        this.allReviewsShown.set(false);
        dialog.showModal();
      }
      if (!open && dialog.open) dialog.close();
    });
    // Fresh reviews (another book, or one I just saved) close the form and "Add another review";
    // when saving fails they stay open with what I wrote
    effect(() => {
      this.reviews();
      untracked(() => {
        this.editingWords.set(false);
        this.reviewingAgain.set(false);
      });
    });
  }

  // The content fills the dialog, so a click on the dialog itself is the backdrop
  onClick(event: MouseEvent): void {
    if (event.target === this.dialog().nativeElement) this.dialog().nativeElement.close();
  }

  // Esc, the × and the backdrop all end up here through the dialog's close event
  onClose(): void {
    if (this.book() !== null) this.closed.emit();
  }

  close(): void {
    this.dialog().nativeElement.close();
  }

  hasWords(review: BookReview): boolean {
    return !!(review.reviewHeader?.trim() || review.reviewText?.trim());
  }

  reviewDate(review: BookReview): string {
    return formatMoment(review.createdAt);
  }
}
