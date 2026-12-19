import { ReasonDialogOptions } from '../components/layout/reason-dialog/reason-dialog.component';
import { ReviewService } from '../Services/review.service';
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
