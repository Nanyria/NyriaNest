import { ReasonDialogOptions } from '../components/layout/reason-dialog/reason-dialog.component';
import { ReviewService } from '../Services/review.service';
import { BookService } from '../Services/book.services';
import { ReviewReportReason } from './Enums/enum';

// Reporting a review (#190): the book popup's reviews and a user's reviews page open the same
// reason dialog. The reasons are REASON_PRESETS['report-review'] and Other, as the API takes them.
const REPORT_REASONS: Record<string, ReviewReportReason> = {
  'Spam': ReviewReportReason.Spam,
  'Rude or hurtful': ReviewReportReason.RudeOrHurtful,
  'Off topic': ReviewReportReason.OffTopic,
  'Spoilers': ReviewReportReason.Spoilers,
  'Other': ReviewReportReason.Other,
};

/** The reason as the admins' list shows it */
export function reportReasonLabel(reason: ReviewReportReason): string {
  return Object.keys(REPORT_REASONS).find((label) => REPORT_REASONS[label] === reason) ?? 'Other';
}

/** "Spam ×2, Off topic": each reason once, the most given first */
export function reportReasonsSummary(reasons: ReviewReportReason[]): string {
  const counts = new Map<ReviewReportReason, number>();
  for (const r of reasons) counts.set(r, (counts.get(r) ?? 0) + 1);
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([r, n]) => (n > 1 ? `${reportReasonLabel(r)} ×${n}` : reportReasonLabel(r)))
    .join(', ');
}

/** An admin removes a review with a reason the author is told (#50): the user details page and
 *  the reported reviews (#190) */
export function removeReviewOptions(books: BookService, reviewId: number, title: string, hasRating: boolean): ReasonDialogOptions {
  return {
    kind: 'remove-review',
    title: `Remove the review of "${title}"?`,
    message: hasRating ? 'The review and its rating are removed.' : 'The review is removed.',
    reasonLabel: 'Reason (the author sees it)',
    confirmLabel: 'Remove review',
    icon: 'chat-square-x',
    danger: true,
    action: (reason) => books.removeReviewAsAdmin(reviewId, reason),
    fallbackError: "The review couldn't be removed.",
  };
}

const DETAILS_MAX_LENGTH = 300; // ReviewReport.DetailsMaxLength

export const REPORTED_TOAST = 'Thanks, an admin will look at it.';

/** The report dialog for review <reviewId>, by <writer> */
export function reportReviewOptions(reviews: ReviewService, reviewId: number, writer: string): ReasonDialogOptions {
  return {
    kind: 'report-review',
    title: `Report ${writer}'s review?`,
    message: 'An admin looks at it and decides whether it stays. The review stays visible until then.',
    reasonLabel: "What's wrong with it?",
    details: { label: 'Anything to add? (optional)', maxLength: DETAILS_MAX_LENGTH },
    confirmLabel: 'Report review',
    icon: 'flag',
    action: (reason, _date, details) => reviews.reportReview(reviewId, REPORT_REASONS[reason], details),
    fallbackError: "The review couldn't be reported.",
  };
}
