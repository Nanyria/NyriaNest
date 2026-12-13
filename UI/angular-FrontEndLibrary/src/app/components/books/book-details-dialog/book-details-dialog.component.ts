import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  afterRenderEffect,
  computed,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { UserLinkComponent } from '../../layout/user-link/user-link.component';
import { MenuDirective } from '../../layout/menu/menu.directive';
import { BookReview, LibraryBook } from '../../../Models/interfaces';
import {
  BookTypeDisplayNames,
  BookTypeEnums,
  GenreDisplayNames,
  LanguageDisplayNames,
  LanguageEnums,
  ReadingStateEnum,
} from '../../../Helpers/Enums/enum';
import { DEFAULT_PROFILE_PICTURE } from '../../../Helpers/profile-pictures';
import { formatMoment } from '../../../Helpers/loan-dates';
import { readingPercent } from '../../../Helpers/reading-state';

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
  imports: [UserLinkComponent, MenuDirective],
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
  readonly closed = output<void>();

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

  readonly meta = computed(() => {
    const b = this.book();
    if (!b) return [];
    return [
      GenreDisplayNames[b.genre],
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

  readonly shownReviews = computed(() => {
    const all = this.reviews() ?? [];
    return this.allReviewsShown() ? all : all.slice(0, REVIEWS_SHOWN);
  });

  readonly hiddenReviewCount = computed(
    () => (this.reviews()?.length ?? 0) - this.shownReviews().length,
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

  // Ratings are whole stars, 1–5
  stars(rating: number | undefined): number[] {
    const n = Math.max(0, Math.min(5, Math.round(rating ?? 0)));
    return Array.from({ length: 5 }, (_, i) => (i < n ? 1 : 0));
  }

  reviewDate(review: BookReview): string {
    return formatMoment(review.createdAt);
  }
}
