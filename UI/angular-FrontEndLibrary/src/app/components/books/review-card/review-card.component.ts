import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { formatMoment } from '../../../Helpers/loan-dates';
import { StarsComponent } from '../stars/stars.component';
import { TipDirective } from '../../layout/tip/tip.directive';

/** What a review card shows: the fields every review type has (BookReview, UserReview, UserPageReview) */
export interface ShownReview {
  reviewHeader?: string | null;
  reviewText?: string | null;
  rating: number | null; // half stars, 1–10; null on old reviews without stars
  createdAt: string;
}

// One review, shown (#188): who or what in the head (projected: the reviewer's name in the
// popup, the book in a user's list), the date, the stars, the heading and the text. An
// optional action menu goes at the end of the head. The parent gives the list and its rows.
//   <app-review-card [review]="r">
//     <strong reviewCardWho>…</strong>
//     <button reviewCardActions>…</button>
//   </app-review-card>
// openable: the head is one button, so actions can't go in it. With withAside, [reviewCardAside]
// goes beside the button, left of the stars and date (Discover > Reviews: the reviewer, a link),
// and [reviewCardEnd] goes last, outside the button (Discover's report flag, #190); on a
// collapsible card it's at the bottom right under the text, only while the card is open, so the
// review has been read first. openForActions: every card has the arrow, short ones too. byline (with
// withAside): the aside over the date at the right, the stars on a line of their own under the head.
// collapsible: the text shows two lines, and a round arrow (nn-card-toggle) opens the rest.
// The arrow sits on the bottom border of the parent's row, so that row is position: relative
// and leaves 16px below it.
// fit: the card fills its parent's height (a fixed-height slide) and the text shows as much
// as fits, fading out where it's cut.
// byline with a cover (Discover's latest reviews): the stars go under the title and author,
// beside the cover. A parent can set --review-cover-width, --review-cover-height and
// --review-stars-size.
let nextId = 0;

@Component({
  selector: 'app-review-card',
  standalone: true,
  templateUrl: './review-card.component.html',
  styleUrls: ['./review-card.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [StarsComponent, NgTemplateOutlet, TipDirective],
  host: {
    '[class.review-card--fit]': 'fit()',
    '[class.review-card--book]': 'cover() !== undefined',
    '[class.review-card--byline]': 'byline()',
  },
})
export class ReviewCardComponent {
  readonly review = input.required<ShownReview>();
  /** Which words show: all; only the heading (the user page's "Recent reviews"); none (a
   *  closed row in a user's list, which opens with its round arrow) */
  readonly words = input<'all' | 'heading' | 'none'>('all');

  /** The popup's list: two lines of text, the rest behind a round arrow */
  readonly collapsible = input(false);
  /** Collapsible: the arrow on every card, not only long ones, as [reviewCardEnd] shows only
   *  while open (Discover > Reviews' report flag) */
  readonly openForActions = input(false);
  /** Collapsible, but open to start with (the review the popup was opened for) */
  readonly startOpen = input(false);
  /** The user page's slides: the text fills the card's fixed height, and fades where it's cut */
  readonly fit = input(false);
  /** The book's cover, left of the head (the user page's slides). Given (null = no cover of its
   *  own, the brown book), the head is two rows: title and author beside stars and date. */
  readonly cover = input<string | null | undefined>(undefined);
  readonly fallbackCover = 'assets/images/book-covers/BrownBook.webp';
  /** The head is one button that emits headClick (no actions in the head then) */
  readonly openable = input(false);
  /** Openable with a [reviewCardAside] (Discover > Reviews: the reviewer): the button holds the
   *  cover, title and author; the aside follows it, then the stars and date on the right */
  readonly withAside = input(false);
  /** With withAside: the aside (the reviewer) over the date at the right, the stars under the
   *  head (Home's Latest reviews: [title | reviewer] over [author | date]) */
  readonly byline = input(false);
  readonly headClick = output<void>();
  /** The round arrow opened (true) or closed (false) the text: Discover > Reviews lets an open
   *  card reach over the next row */
  readonly openChange = output<boolean>();

  readonly date = computed(() => formatMoment(this.review().createdAt));
  readonly textId = `review-text-${nextId++}`;
  readonly open = linkedSignal(() => this.startOpen());
  /** Closing on a paper scroll: the text rolls back up to its two lines before it is clamped
   *  (review-card-roll-up, as long as the unrolling) */
  readonly rollingUp = signal(false);
  /** The text is longer than its space: only then is there an arrow (collapsible) or a fade (fit) */
  readonly overflows = signal(false);

  private readonly text = viewChild<ElementRef<HTMLElement>>('text');
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  constructor() {
    // Measured again when the size changes (a wider popup can fit it all). Collapsible compares
    // with two lines, so a review that starts open gets an arrow only if it's long.
    let observer: ResizeObserver | undefined;
    effect(() => {
      observer?.disconnect();
      const el = this.text()?.nativeElement;
      if (!el || !(this.collapsible() || this.fit())) return;
      observer = new ResizeObserver(() => {
        if (this.fit()) {
          this.overflows.set(el.scrollHeight > el.clientHeight + 1);
          return;
        }
        const style = getComputedStyle(el);
        const line = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.5;
        this.overflows.set(el.scrollHeight > line * 2 + 1);
      });
      observer.observe(el);
    });
    inject(DestroyRef).onDestroy(() => observer?.disconnect());

    // Closed, by its arrow or by another card opening (startOpen turns false): on a paper
    // scroll the text rolls up first, unless less motion is asked for
    let wasOpen = this.open();
    let rollTimer: ReturnType<typeof setTimeout> | undefined;
    effect(() => {
      const open = this.open();
      if (open) {
        clearTimeout(rollTimer);
        this.rollingUp.set(false);
      } else if (wasOpen && this.onScroll() && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
        this.rollingUp.set(true);
        rollTimer = setTimeout(() => this.rollingUp.set(false), 350);
      }
      wasOpen = open;
    });
    inject(DestroyRef).onDestroy(() => clearTimeout(rollTimer));
  }

  /** On a paper scroll (Discover > Reviews), where the text unrolls and rolls up */
  private onScroll(): boolean {
    return !!this.host.nativeElement.closest('.nn-scroll');
  }

  toggle() {
    this.open.set(!this.open());
    this.openChange.emit(this.open());
  }
}
