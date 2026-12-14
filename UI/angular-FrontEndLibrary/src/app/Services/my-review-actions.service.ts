import { Injectable, inject } from '@angular/core';
import { Observable, firstValueFrom } from 'rxjs';
import { ReviewService } from './review.service';
import { ToastService } from './toast.service';
import { ConfirmService } from './confirm.service';

/** Saving or deleting one of my reviews, with its messages (#187, #188). Shared by the review
 *  editor (the book popup, my reviews list) and the list's ⋮ Delete. */
@Injectable({
  providedIn: 'root',
})
export class MyReviewActionsService {
  private reviewService = inject(ReviewService);
  private toast = inject(ToastService);
  private confirm = inject(ConfirmService);

  /** Runs a save; a toast either way. True when it worked. */
  async run(action: Observable<unknown>, success: string, icon: string, failure: string): Promise<boolean> {
    try {
      await firstValueFrom(action);
      this.toast.success(success, icon);
      return true;
    } catch (err: unknown) {
      const reason: string | undefined = (err as { error?: { errorMessages?: string[] } })?.error?.errorMessages?.[0];
      this.toast.error(reason ? `${failure} ${reason}` : failure);
      return false;
    }
  }

  /** Asks first ("Your rating goes too."), then deletes. True when it's gone.
   *  stillWanted: checked after the question, e.g. the popup may have moved to another book. */
  async delete(review: { id: number; rating: number | null }, title: string, stillWanted = () => true): Promise<boolean> {
    const confirmed = await this.confirm.confirm({
      title: `Delete your review of "${title}"?`,
      message: review.rating !== null ? 'Your rating goes too.' : undefined,
      confirmLabel: 'Delete review',
      danger: true,
      icon: 'trash3',
    });
    if (!confirmed || !stillWanted()) return false;
    return this.run(
      this.reviewService.deleteReview(review.id),
      `Your review of "${title}" is deleted.`,
      'trash3',
      "Your review couldn't be deleted.",
    );
  }
}
