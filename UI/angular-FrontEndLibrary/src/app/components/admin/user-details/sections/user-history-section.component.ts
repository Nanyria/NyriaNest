import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { Subscription } from 'rxjs';
import { UserActivityItem, UserActivityType } from '../../../../Models/interfaces';
import { UserService } from '../../../../Services/user.service';
import { formatMoment } from '../../../../Helpers/loan-dates';
import { FoldPanelComponent } from '../../../layout/fold-panel/fold-panel.component';

const PAGE_SIZE = 20;

// A request row's status, and a history row's book status, in words
const REQUEST_STATUS: Record<string, string> = {
  Requested: 'Waiting',
  Lent: 'Lent',
  Declined: 'Declined',
  Cancelled: 'Cancelled',
  Expired: 'Expired',
  Queued: 'In the queue',
};
const BOOK_STATUS: Record<string, string> = {
  CheckedOut: 'Lent out',
  Returned: 'Returned',
  Overdue: 'Overdue',
  Reserved: 'Reserved',
  Available: 'Available',
  Added: 'Added',
  Lost: 'Marked lost',
  Removed: 'Removed',
};

// The user's timeline (#63): what they did (history rows are stored under whoever acted)
// and the borrow requests they sent, newest first. Filtered by type; the next page loads
// when the end of the list scrolls into view, or with the "Load more" button.
@Component({
  selector: 'app-user-history-section',
  standalone: true,
  templateUrl: './user-history-section.component.html',
  styleUrls: ['./user-sections.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [FoldPanelComponent],
  host: { class: 'ud-section' },
})
export class UserHistorySectionComponent {
  private userService = inject(UserService);

  readonly userId = input.required<string>();
  readonly version = input(0);

  readonly types: { value: UserActivityType | null; label: string }[] = [
    { value: null, label: 'All' },
    { value: 'loans', label: 'Loans' },
    { value: 'reservations', label: 'Reservations' },
    { value: 'requests', label: 'Requests' },
    { value: 'other', label: 'Other' },
  ];

  readonly type = signal<UserActivityType | null>(null);
  readonly rows = signal<UserActivityItem[]>([]);
  readonly total = signal(0);
  readonly loading = signal(false);
  readonly error = signal(false);
  private page = 0;
  private request?: Subscription;

  readonly hasMore = computed(() => this.rows().length < this.total());
  readonly formatMoment = formatMoment;

  // The end of the list: when it scrolls into view, the next page loads
  private readonly end = viewChild<ElementRef<HTMLElement>>('end');
  private observer?: IntersectionObserver;

  constructor() {
    effect(() => {
      this.userId();
      this.version();
      this.type();
      untracked(() => this.restart());
    });

    effect(() => {
      const el = this.end()?.nativeElement;
      this.observer?.disconnect();
      if (!el || typeof IntersectionObserver === 'undefined') return;
      this.observer = new IntersectionObserver((entries) => {
        if (entries.some((e) => e.isIntersecting)) this.more();
      });
      this.observer.observe(el);
    });

    inject(DestroyRef).onDestroy(() => {
      this.observer?.disconnect();
      this.request?.unsubscribe();
    });
  }

  setType(t: UserActivityType | null) {
    this.type.set(t);
  }

  private restart() {
    this.request?.unsubscribe();
    this.rows.set([]);
    this.total.set(0);
    this.page = 0;
    this.loading.set(false);
    this.more();
  }

  more() {
    if (this.loading() || (this.page > 0 && !this.hasMore())) return;
    this.loading.set(true);
    this.error.set(false);
    const next = this.page + 1;
    this.request = this.userService.getUserHistory(this.userId(), this.type(), next, PAGE_SIZE).subscribe({
      next: (res) => {
        this.page = next;
        this.rows.update((rows) => [...rows, ...res.result.items]);
        this.total.set(res.result.totalCount);
        this.loading.set(false);
      },
      error: () => {
        this.loading.set(false);
        this.error.set(true);
      },
    });
  }

  label(r: UserActivityItem): string {
    if (r.type === 'requests') return 'Asked to borrow';
    return BOOK_STATUS[r.status] ?? r.status;
  }

  requestStatus(r: UserActivityItem): string {
    return REQUEST_STATUS[r.status] ?? r.status;
  }

  icon(r: UserActivityItem): string {
    switch (r.type) {
      case 'loans': return 'book';
      case 'reservations': return 'bookmark';
      case 'requests': return 'envelope';
      default: return 'dot';
    }
  }
}
