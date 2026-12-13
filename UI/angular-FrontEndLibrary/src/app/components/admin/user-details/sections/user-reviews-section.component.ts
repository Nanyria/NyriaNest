import { ChangeDetectionStrategy, Component, effect, inject, input, output, signal, untracked } from '@angular/core';
import { UserReview } from '../../../../Models/interfaces';
import { UserService } from '../../../../Services/user.service';
import { BookService } from '../../../../Services/book.services';
import { ToastService } from '../../../../Services/toast.service';
import { MenuDirective } from '../../../layout/menu/menu.directive';
import { ReasonDialogComponent, ReasonDialogOptions } from '../../../layout/reason-dialog/reason-dialog.component';
import { formatMoment } from '../../../../Helpers/loan-dates';
import { formatStars } from '../../../../Helpers/ratings';
import { FoldPanelComponent } from '../../../layout/fold-panel/fold-panel.component';

type State = { kind: 'loading' } | { kind: 'error' } | { kind: 'ready'; reviews: UserReview[] };

interface Pending {
  options: ReasonDialogOptions;
  success: string;
}

// The user's reviews and ratings, newest first (#63). An admin can remove a review with a
// reason; the author gets a notification with it (#50).
@Component({
  selector: 'app-user-reviews-section',
  standalone: true,
  templateUrl: './user-reviews-section.component.html',
  styleUrls: ['./user-sections.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [FoldPanelComponent, MenuDirective, ReasonDialogComponent],
  host: { class: 'ud-section' },
})
export class UserReviewsSectionComponent {
  private userService = inject(UserService);
  private bookService = inject(BookService);
  private toast = inject(ToastService);

  readonly userId = input.required<string>();
  readonly version = input(0);
  readonly changed = output<void>();

  readonly state = signal<State>({ kind: 'loading' });
  readonly pending = signal<Pending | null>(null);

  readonly formatMoment = formatMoment;
  readonly formatStars = formatStars;

  constructor() {
    effect(() => {
      this.userId();
      this.version();
      untracked(() => this.load());
    });
  }

  load() {
    this.state.set({ kind: 'loading' });
    this.userService.getUserReviews(this.userId()).subscribe({
      next: (res) => this.state.set({ kind: 'ready', reviews: res.result ?? [] }),
      error: () => this.state.set({ kind: 'error' }),
    });
  }

  reviews(): UserReview[] {
    const s = this.state();
    return s.kind === 'ready' ? s.reviews : [];
  }

  // #187: the review stays with the work when its copy is deleted
  bookTitle(r: UserReview): string {
    return r.book?.title ?? 'A deleted book';
  }

  removeReview(r: UserReview) {
    this.pending.set({
      options: {
        kind: 'remove-review',
        title: `Remove the review of "${this.bookTitle(r)}"?`,
        message: r.rating !== null ? 'The review and its rating are removed.' : 'The review is removed.',
        reasonLabel: 'Reason (the author sees it)',
        confirmLabel: 'Remove review',
        icon: 'chat-square-x',
        danger: true,
        action: (reason) => this.bookService.removeReviewAsAdmin(r.id, reason),
        fallbackError: "The review couldn't be removed.",
      },
      success: `The review of "${this.bookTitle(r)}" is removed.`,
    });
  }

  onDialogClosed(done: boolean) {
    const p = this.pending();
    this.pending.set(null);
    if (!done || !p) return;
    this.toast.success(p.success);
    this.changed.emit();
  }
}
