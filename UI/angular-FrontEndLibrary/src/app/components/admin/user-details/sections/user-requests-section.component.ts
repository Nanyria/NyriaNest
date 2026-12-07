import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { UserActivityItem } from '../../../../Models/interfaces';
import { UserService } from '../../../../Services/user.service';
import { BorrowRequestsService } from '../../../../Services/borrow-requests.service';
import { ToastService } from '../../../../Services/toast.service';
import { ReasonDialogComponent, ReasonDialogOptions } from '../../../layout/reason-dialog/reason-dialog.component';
import { formatMoment } from '../../../../Helpers/loan-dates';
import { FoldPanelComponent } from '../../../layout/fold-panel/fold-panel.component';

type State = { kind: 'loading' } | { kind: 'error' } | { kind: 'ready'; rows: UserActivityItem[] };

// The newest requests are plenty: an open request expires if the owner doesn't answer,
// so an old one is never still open. Finished requests are in the history (Requests filter).
const NEWEST = 50;

// The borrow requests the user is waiting on (#63), from their timeline's request rows.
// An admin can cancel one with a reason; the friend and the owner are told why.
@Component({
  selector: 'app-user-requests-section',
  standalone: true,
  templateUrl: './user-requests-section.component.html',
  styleUrls: ['./user-sections.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [FoldPanelComponent, ReasonDialogComponent],
  host: { class: 'ud-section' },
})
export class UserRequestsSectionComponent {
  private userService = inject(UserService);
  private requests = inject(BorrowRequestsService);
  private toast = inject(ToastService);

  readonly userId = input.required<string>();
  readonly version = input(0); // the page bumps it after any change, to reload
  readonly changed = output<void>();

  readonly state = signal<State>({ kind: 'loading' });
  readonly dialog = signal<ReasonDialogOptions | null>(null);
  private cancelled = '';

  readonly open = computed(() => {
    const s = this.state();
    return s.kind === 'ready' ? s.rows.filter((r) => r.status === 'Requested' && r.requestId) : [];
  });

  readonly formatMoment = formatMoment;

  constructor() {
    effect(() => {
      const id = this.userId();
      this.version();
      untracked(() => this.load(id));
    });
  }

  load(id = this.userId()) {
    this.state.set({ kind: 'loading' });
    this.userService.getUserHistory(id, 'requests', 1, NEWEST).subscribe({
      next: (res) => this.state.set({ kind: 'ready', rows: res.result.items }),
      error: () => this.state.set({ kind: 'error' }),
    });
  }

  cancel(r: UserActivityItem) {
    this.cancelled = r.bookTitle;
    this.dialog.set({
      kind: 'cancel-request',
      title: `Cancel the request for "${r.bookTitle}"?`,
      message: 'The request ends; the friend and the owner are told why.',
      reasonLabel: 'Reason (the friend and the owner see it)',
      confirmLabel: 'Cancel request',
      icon: 'x-circle',
      danger: true,
      action: (reason) => this.requests.adminCancel(r.requestId!, reason),
      fallbackError: "The request couldn't be cancelled.",
    });
  }

  onDialogClosed(done: boolean) {
    this.dialog.set(null);
    if (!done) return;
    this.toast.success(`The request for "${this.cancelled}" is cancelled.`);
    this.changed.emit();
  }
}
