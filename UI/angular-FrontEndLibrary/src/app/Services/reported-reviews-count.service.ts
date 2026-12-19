import { Injectable, inject, signal } from '@angular/core';
import { ReviewService } from './review.service';

// How many reviews have open reports (#190), for the admin menu's count. Not live (#129):
// loaded when an admin logs in or opens the Admin menu, and set by the Reported reviews page
// as it loads and as reviews are kept or deleted there.
@Injectable({
  providedIn: 'root',
})
export class ReportedReviewsCountService {
  private reviewService = inject(ReviewService);
  private readonly countSignal = signal(0);
  readonly count = this.countSignal.asReadonly();

  refresh(): void {
    this.reviewService.getReportedReviews().subscribe({
      next: (res) => this.countSignal.set(res.isSuccess ? (res.result ?? []).length : 0),
      error: () => {}, // the count stays as it was
    });
  }

  set(count: number): void {
    this.countSignal.set(count);
  }
}
