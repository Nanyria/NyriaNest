import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { formatMoment } from '../../../Helpers/loan-dates';
import { halfStarsLabel, starIcons } from '../../../Helpers/ratings';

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
@Component({
  selector: 'app-review-card',
  standalone: true,
  templateUrl: './review-card.component.html',
  styleUrls: ['./review-card.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ReviewCardComponent {
  readonly review = input.required<ShownReview>();
  /** Which words show: all; only the heading (the user page's "Recent reviews"); none (a
   *  closed row in a user's list, which opens with its round arrow) */
  readonly words = input<'all' | 'heading' | 'none'>('all');

  readonly date = computed(() => formatMoment(this.review().createdAt));
  readonly stars = computed(() => {
    const rating = this.review().rating;
    return rating === null ? null : { icons: starIcons(rating), label: `${halfStarsLabel(rating)} out of 5` };
  });
}
