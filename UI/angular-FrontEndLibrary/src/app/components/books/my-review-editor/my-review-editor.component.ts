import { ChangeDetectionStrategy, Component, effect, inject, input, output, signal, untracked } from '@angular/core';
import { Observable } from 'rxjs';
import { StarRatingComponent } from '../star-rating/star-rating.component';
import { ReviewService } from '../../../Services/review.service';
import { MyReviewActionsService } from '../../../Services/my-review-actions.service';
import { formatMoment } from '../../../Helpers/loan-dates';
import { halfStarsLabel } from '../../../Helpers/ratings';

/** One of my reviews, as the editor needs it (BookReview and UserPageReview both fit) */
export interface EditableReview {
  id: number;
  reviewHeader: string | null;
  reviewText: string | null;
  rating: number | null; // half stars, 1–10; null on old reviews without stars
  createdAt: string;
}

let nextId = 0;

// My review of a book (#187), shared by the book popup and my reviews list (#188). One click
// on the stars saves at once (a new review, or the new rating on mine; its words stay). The
// words form, Delete (after a confirm) and "Add another review" (a reread) are here too.
// After a save it says "changed": the parent reloads, and the new review closes the form.
@Component({
  selector: 'app-my-review-editor',
  standalone: true,
  templateUrl: './my-review-editor.component.html',
  styleUrls: ['./my-review-editor.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [StarRatingComponent],
})
export class MyReviewEditorComponent {
  private reviewService = inject(ReviewService);
  private actions = inject(MyReviewActionsService);

  /** My latest review of the work; null = not rated yet ("Rate this book") */
  readonly review = input<EditableReview | null>(null);
  /** The book's title, for the labels and the messages */
  readonly title = input.required<string>();
  /** The copy a new review is written on; null = none to write on (it's gone), so no new review */
  readonly bookId = input<number | string | null>(null);
  /** The head's words over my review */
  readonly heading = input('Your review');
  /** Open with the words form showing (Edit in my reviews list) */
  readonly startEditing = input(false);
  /** A review was saved or deleted */
  readonly changed = output<void>();

  readonly saving = signal(false);
  /** The form for my heading and text is open */
  readonly editingWords = signal(false);
  /** "Add another review" (a reread): empty stars that post a new review */
  readonly reviewingAgain = signal(false);

  /** Unique ids for the form's labels: a list has many editors */
  readonly idPrefix = `my-review-${nextId++}`;

  constructor() {
    // A fresh review (another book, or one I just saved) closes the form and "Add another
    // review"; when saving fails they stay open with what I wrote
    effect(() => {
      this.review();
      const editing = this.startEditing();
      untracked(() => {
        this.editingWords.set(editing);
        this.reviewingAgain.set(false);
      });
    });
  }

  hasWords(review: EditableReview): boolean {
    return !!(review.reviewHeader?.trim() || review.reviewText?.trim());
  }

  date(review: EditableReview): string {
    return formatMoment(review.createdAt);
  }

  /** review null = a new review */
  rate(review: EditableReview | null, rating: number) {
    const bookId = this.bookId();
    if (!review && bookId === null) return;
    const body = { rating, reviewHeader: review?.reviewHeader ?? null, reviewText: review?.reviewText ?? null };
    this.write(
      review ? this.reviewService.editReview(review.id, body) : this.reviewService.createReview(bookId!, body),
      `You gave "${this.title()}" ${halfStarsLabel(rating)}.`,
      'star-fill',
      "Your rating couldn't be saved.",
    );
  }

  saveWords(review: EditableReview, reviewHeader: string, reviewText: string) {
    if (review.rating === null) return; // stars are required; the form says so
    this.write(
      this.reviewService.editReview(review.id, {
        rating: review.rating,
        reviewHeader: reviewHeader.trim() || null,
        reviewText: reviewText.trim() || null,
      }),
      `Your review of "${this.title()}" is saved.`,
      'chat-left-text',
      "Your review couldn't be saved.",
    );
  }

  async delete(review: EditableReview) {
    // Still the same review after the question: the popup may have moved on to another book
    if (this.saving()) return;
    this.saving.set(true);
    const deleted = await this.actions.delete(review, this.title(), () => this.review()?.id === review.id);
    this.saving.set(false);
    if (deleted) this.changed.emit();
  }

  // One save at a time, so a double click can't post two reviews
  private async write(action: Observable<unknown>, success: string, icon: string, failure: string) {
    if (this.saving()) return;
    this.saving.set(true);
    const saved = await this.actions.run(action, success, icon, failure);
    this.saving.set(false);
    if (saved) this.changed.emit();
  }
}
