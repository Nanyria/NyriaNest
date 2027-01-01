import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  afterRenderEffect,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { UserLinkComponent } from '../../layout/user-link/user-link.component';
import { ReasonDialogComponent, ReasonDialogOptions } from '../../layout/reason-dialog/reason-dialog.component';
import { ReviewService } from '../../../Services/review.service';
import { ToastService } from '../../../Services/toast.service';
import { REPORTED_TOAST, reportReviewOptions } from '../../../Helpers/review-reports';
import { MenuDirective } from '../../layout/menu/menu.directive';
import { ReviewCardComponent } from '../review-card/review-card.component';
import { MyReviewEditorComponent } from '../my-review-editor/my-review-editor.component';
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
import { readingPercent } from '../../../Helpers/reading-state';
import { formatStars, ratingCountLabel } from '../../../Helpers/ratings';
import { TipDirective } from '../../layout/tip/tip.directive';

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
  /** Greyed out, with why under the label (#64: Remove while Reading or Read) */
  disabled?: boolean;
  hint?: string;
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
  imports: [TipDirective, UserLinkComponent, MenuDirective, ScrollAreaComponent, ReviewCardComponent, MyReviewEditorComponent, ReasonDialogComponent],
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
  /** A review to bring into view once the reviews load (#188: opened from the user page) */
  readonly focusReviewId = input<number | null>(null);
  readonly closed = output<void>();
  /** I saved or deleted a review (#187): the popup reloads the reviews */
  readonly reviewChanged = output<void>();

  /** How far into the e-book (#67): "42%" while Reading with a saved place; follows the state
   *  set here, so marking it Read hides it at once */
  readonly progress = computed(() => {
    const state = this.readingState();
    const b = this.book();
    return state === null || !b ? null : readingPercent(state, b.readingFraction);
  });

  private dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private scrollArea = viewChild(ScrollAreaComponent);
  private injector = inject(Injector);
  private reviewService = inject(ReviewService);
  private toast = inject(ToastService);
  /** Reviews I've reported since the list loaded: the menu shows "Reported" at once */
  private readonly reportedNow = signal<ReadonlySet<number>>(new Set());
  /** The report dialog, while it's open, and the review it's for */
  readonly reporting = signal<{ reviewId: number; options: ReasonDialogOptions } | null>(null);
  /** The review brought into view: opened and marked for a moment */
  readonly focusedReviewId = signal<number | null>(null);
  readonly allReviewsShown = signal(false);
  readonly fallbackCover = 'assets/images/book-covers/BrownBook.svg';
  readonly defaultPicture = DEFAULT_PROFILE_PICTURE;
  readonly formatStars = formatStars;
  readonly ratingCountLabel = ratingCountLabel;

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

  /** #190: any logged-in reader, admins too, may report someone else's review */
  canReport(r: BookReview): boolean {
    const me = this.me();
    return !!me && r.userId !== me;
  }

  isReported(r: BookReview): boolean {
    return r.reportedByMe || this.reportedNow().has(r.id);
  }

  report(r: BookReview) {
    this.reporting.set({ reviewId: r.id, options: reportReviewOptions(this.reviewService, r.id, r.userName) });
  }

  onReportClosed(done: boolean) {
    const r = this.reporting();
    this.reporting.set(null);
    if (!done || !r) return;
    this.reportedNow.update((ids) => new Set(ids).add(r.reviewId));
    this.toast.success(REPORTED_TOAST);
  }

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

    // The review it was opened for (#188), once the reviews are in: shows them all if it's
    // hidden, then scrolls to it. My newest review is in my editor, so that's where it goes.
    // Only once: a reload after a change leaves the list where it is.
    effect(() => {
      const id = this.focusReviewId();
      const reviews = this.reviews();
      untracked(() => {
        if (id === null) this.focusedReviewId.set(null);
        if (id === null || reviews === null || this.focusedReviewId() === id) return;
        const index = this.otherReviews().findIndex((r) => r.id === id);
        if (index >= REVIEWS_SHOWN) this.allReviewsShown.set(true);
        this.focusedReviewId.set(id);
        afterNextRender(
          () => {
            const item = this.dialog().nativeElement.querySelector<HTMLElement>(`[data-review-id="${id}"]`);
            if (item) this.scrollArea()?.centerOn(item);
          },
          { injector: this.injector },
        );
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
}
