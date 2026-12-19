import { ChangeDetectionStrategy, Component, effect, inject, input, output, signal, untracked } from '@angular/core';
import { UserReview } from '../../../../Models/interfaces';
import { UserService } from '../../../../Services/user.service';
import { BookService } from '../../../../Services/book.services';
import { ToastService } from '../../../../Services/toast.service';
import { MenuDirective } from '../../../layout/menu/menu.directive';
import { ReasonDialogComponent, ReasonDialogOptions } from '../../../layout/reason-dialog/reason-dialog.component';
import { ReviewCardComponent } from '../../../books/review-card/review-card.component';
import { FoldPanelComponent } from '../../../layout/fold-panel/fold-panel.component';
import { removeReviewOptions } from '../../../../Helpers/review-reports';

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
  imports: [FoldPanelComponent, MenuDirective, ReasonDialogComponent, ReviewCardComponent],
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
      options: removeReviewOptions(this.bookService, r.id, this.bookTitle(r), r.rating !== null),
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
