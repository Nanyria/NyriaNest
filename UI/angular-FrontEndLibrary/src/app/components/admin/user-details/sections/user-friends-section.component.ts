import { ChangeDetectionStrategy, Component, effect, inject, input, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { FriendsOverview, FriendshipItem } from '../../../../Models/interfaces';
import { UserService } from '../../../../Services/user.service';
import { formatMoment } from '../../../../Helpers/loan-dates';
import { DEFAULT_PROFILE_PICTURE } from '../../../../Helpers/profile-pictures';
import { FriendshipStatus } from '../../../../Helpers/Enums/enum';
import { FoldPanelComponent } from '../../../layout/fold-panel/fold-panel.component';

type State = { kind: 'loading' } | { kind: 'error' } | { kind: 'ready'; overview: FriendsOverview };

// The user's friends, pending requests and sharing limits, read-only (#168).
// "I" in the DTO is the user on the page, "friend" the other person.
@Component({
  selector: 'app-user-friends-section',
  standalone: true,
  templateUrl: './user-friends-section.component.html',
  styleUrls: ['./user-sections.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [FoldPanelComponent, RouterLink],
  host: { class: 'ud-section' },
})
export class UserFriendsSectionComponent {
  private userService = inject(UserService);

  readonly userId = input.required<string>();
  readonly version = input(0);

  readonly state = signal<State>({ kind: 'loading' });

  readonly formatMoment = formatMoment;
  readonly defaultPicture = DEFAULT_PROFILE_PICTURE;

  constructor() {
    effect(() => {
      this.userId();
      this.version();
      untracked(() => this.load());
    });
  }

  load() {
    this.state.set({ kind: 'loading' });
    this.userService.getUserFriends(this.userId()).subscribe({
      next: (res) =>
        res.result
          ? this.state.set({ kind: 'ready', overview: res.result })
          : this.state.set({ kind: 'error' }),
      error: () => this.state.set({ kind: 'error' }),
    });
  }

  overview(): FriendsOverview | null {
    const s = this.state();
    return s.kind === 'ready' ? s.overview : null;
  }

  // One table: friends by name, then the pending requests (sent and received) newest first
  rows(o: FriendsOverview): FriendshipItem[] {
    const pending = [...o.sent, ...o.received].sort((a, b) => b.requestedAt.localeCompare(a.requestedAt));
    return [...o.friends, ...pending];
  }

  isFriend(f: FriendshipItem): boolean {
    return f.status === FriendshipStatus.Accepted;
  }

  // "Physical books, e-books", or "Nothing"
  shared(physical: boolean, ebooks: boolean): string {
    const text = [physical && 'physical books', ebooks && 'e-books'].filter(Boolean).join(', ');
    return text ? text[0].toUpperCase() + text.slice(1) : 'Nothing';
  }
}
