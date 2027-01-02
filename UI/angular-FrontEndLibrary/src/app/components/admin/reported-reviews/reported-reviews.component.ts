import { ChangeDetectionStrategy, Component, effect, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ReportedReview } from '../../../Models/interfaces';
import { ReviewService } from '../../../Services/review.service';
import { BookService } from '../../../Services/book.services';
import { BookPopupService } from '../../../Services/book-popup.service';
import { ToastService } from '../../../Services/toast.service';
import { ReportedReviewsCountService } from '../../../Services/reported-reviews-count.service';
import { DEFAULT_PROFILE_PICTURE } from '../../../Helpers/profile-pictures';
import { formatDay } from '../../../Helpers/loan-dates';
import { removeReviewOptions, reportReasonLabel, reportReasonsSummary } from '../../../Helpers/review-reports';
import { ReviewCardComponent } from '../../books/review-card/review-card.component';
import { ReasonDialogComponent, ReasonDialogOptions } from '../../layout/reason-dialog/reason-dialog.component';
import { TipDirective } from '../../layout/tip/tip.directive';

type State = { kind: 'loading' } | { kind: 'error' } | { kind: 'ready'; rows: ReportedReview[] };

// Reported reviews (#190), /admin/reported-reviews: the reviews readers reported, most reported
// first, then the oldest. Each row is the review (its head opens the book's popup), who reported
// it, why and when, and two answers: Keep closes the reports and tells nobody; Delete is the
// admin delete of the user details page, with a reason the writer is told.
@Component({
  selector: 'app-reported-reviews',
  standalone: true,
  templateUrl: './reported-reviews.component.html',
  styleUrls: ['./reported-reviews.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TipDirective, RouterLink, ReviewCardComponent, ReasonDialogComponent],
})
export class ReportedReviewsComponent {
  private reviewService = inject(ReviewService);
  private bookService = inject(BookService);
  private bookPopup = inject(BookPopupService);
  private toast = inject(ToastService);
  private reportedCount = inject(ReportedReviewsCountService);

  readonly defaultPicture = DEFAULT_PROFILE_PICTURE;
  readonly formatDay = formatDay;
  readonly reasonLabel = reportReasonLabel;

  readonly state = signal<State>({ kind: 'loading' });
  /** The review being kept, so its buttons wait */
  readonly keeping = signal<number | null>(null);
  /** The remove dialog, while it's open, and the review it's for */
  readonly removing = signal<{ row: ReportedReview; options: ReasonDialogOptions } | null>(null);

  constructor() {
    this.load();
    // The admin menu's count follows the list: as it loads, and as reviews are kept or deleted
    effect(() => {
      const s = this.state();
      if (s.kind === 'ready') this.reportedCount.set(s.rows.length);
    });
  }

  load() {
    this.state.set({ kind: 'loading' });
    this.reviewService.getReportedReviews().subscribe({
      next: (res) => this.state.set(res.isSuccess ? { kind: 'ready', rows: res.result ?? [] } : { kind: 'error' }),
      error: () => this.state.set({ kind: 'error' }),
    });
  }

  summary(row: ReportedReview): string {
    return reportReasonsSummary(row.reports.map((r) => r.reason));
  }

  open(row: ReportedReview) {
    if (row.review.bookId !== null) this.bookPopup.openById(row.review.bookId);
  }

  keep(row: ReportedReview) {
    this.keeping.set(row.review.id);
    this.reviewService.keepReportedReview(row.review.id).subscribe({
      next: () => {
        this.keeping.set(null);
        this.drop(row);
        this.toast.success(`Kept. The reports on ${row.review.userName}'s review are closed.`, 'check2');
      },
      error: () => {
        this.keeping.set(null);
        this.toast.error("The review couldn't be kept.");
      },
    });
  }

  remove(row: ReportedReview) {
    const r = row.review;
    this.removing.set({ row, options: removeReviewOptions(this.bookService, r.id, r.title, r.rating !== null) });
  }

  onRemoveClosed(done: boolean) {
    const p = this.removing();
    this.removing.set(null);
    if (!done || !p) return;
    this.drop(p.row);
    this.toast.success(`The review of "${p.row.review.title}" is removed.`);
  }

  /** Off the list, without loading it again */
  private drop(row: ReportedReview) {
    const s = this.state();
    if (s.kind === 'ready') this.state.set({ kind: 'ready', rows: s.rows.filter((x) => x !== row) });
  }
}
