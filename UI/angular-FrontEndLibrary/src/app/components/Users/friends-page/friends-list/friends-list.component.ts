import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { FriendsService, SharingSetting } from '../../../../Services/friends.service';
import { FriendshipItem, FriendsOverview } from '../../../../Models/interfaces';
import { DEFAULT_PROFILE_PICTURE } from '../../../../Helpers/profile-pictures';
import { ConfirmService } from '../../../../Services/confirm.service';
import { ToastService } from '../../../../Services/toast.service';
import { MenuDirective } from '../../../layout/menu/menu.directive';
import { FilterBarComponent, FilterDef, FilterOption, OutsideChip } from '../../../layout/filter-bar/filter-bar.component';
import { SORT_NAME, SORT_NAME_DESC, SORT_NEWEST, SORT_OLDEST, byText } from '../../../../Helpers/sort-options';
import { FriendsStore, onAvatarError } from '../friends.store';
import { AddFriendDialogComponent } from '../add-friend-dialog/add-friend-dialog.component';
import { AddButtonComponent } from '../../../layout/add-button/add-button.component';

/** The cards above the list (?show=): who shares with me, and who I share my e-books or physical books with */
type FriendShow = 'shares-with-me' | 'my-ebooks' | 'my-physical';

const SHOW_LABELS: Record<FriendShow, string> = {
  'shares-with-me': 'Shares with me',
  'my-ebooks': 'Sharing my e-books',
  'my-physical': 'Sharing my physical books',
};

// The Friends page's Friends tab (/friends): my friends and what I share with each (#84).
// Four cards (All friends, Shares with me, and the two sharing limits, which filter too),
// the shared filter bar (search, sort, They share with me), then the friend cards. The data is the Friends frame's FriendsStore.
@Component({
  selector: 'app-friends-list',
  standalone: true,
  templateUrl: './friends-list.component.html',
  styleUrls: ['./friends-list.component.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [DatePipe, NgTemplateOutlet, RouterLink, MenuDirective, FilterBarComponent, AddFriendDialogComponent, AddButtonComponent],
})
export class FriendsListComponent {
  private store = inject(FriendsStore);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private friendsService = inject(FriendsService);
  private confirmDialog = inject(ConfirmService);
  private toast = inject(ToastService);
  readonly defaultPicture = DEFAULT_PROFILE_PICTURE;
  readonly onAvatarError = onAvatarError;

  // The Add friend card's dialog (the search for people) is open
  adding = false;

  get overview(): FriendsOverview | null {
    return this.store.overview();
  }

  // ---------- The cards, search, sort and filter above the friend list: all in the URL ----------
  // ?show= (a card), ?q= and ?sort= (the shared filter bar) and ?theyShare= (its Filter
  // card), as on My books, so refresh and Back keep them.
  private params = toSignal(this.route.queryParamMap, { initialValue: this.route.snapshot.queryParamMap });

  readonly sortOptions: FilterOption[] = [SORT_NAME, SORT_NAME_DESC, SORT_NEWEST, SORT_OLDEST];
  readonly resultNoun: [string, string] = ['friend', 'friends'];

  // What friends share with me, more precisely than the "Shares with me" card (either kind)
  readonly filterDefs: FilterDef[] = [
    {
      key: 'theyShare',
      label: 'They share with me',
      allLabel: 'Any',
      kind: 'choices',
      options: [
        { value: 'physical', label: 'Physical books' },
        { value: 'ebooks', label: 'E-books' },
      ],
    },
  ];

  /** The card that's on */
  readonly show = computed((): FriendShow | null => {
    const value = this.params().get('show');
    return value === 'shares-with-me' || value === 'my-ebooks' || value === 'my-physical' ? value : null;
  });

  private passesShow(f: FriendshipItem, show: FriendShow | null): boolean {
    switch (show) {
      case 'shares-with-me': return f.friendSharesPhysicalLibrary || f.friendSharesEbooks;
      case 'my-ebooks': return f.iShareEbooks;
      case 'my-physical': return f.iSharePhysicalLibrary;
      default: return true;
    }
  }

  private passesTheyShare(f: FriendshipItem, theyShare: string | null): boolean {
    switch (theyShare) {
      case 'physical': return f.friendSharesPhysicalLibrary;
      case 'ebooks': return f.friendSharesEbooks;
      default: return true;
    }
  }

  // The numbers on the first two cards; the two "Sharing my …" cards show the overview's
  // "7 / 10" (used of the limit, ADR 0005)
  readonly counts = computed(() => {
    const friends = this.store.overview()?.friends ?? [];
    return {
      all: friends.length,
      sharesWithMe: friends.filter((f) => this.passesShow(f, 'shares-with-me')).length,
    };
  });

  /** A card pressed again shows all friends; the search, sort and filter stay */
  setShow(show: FriendShow | null): void {
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { show: show === this.show() ? null : show },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  // The card that's on shows as a chip in the filter bar too, so a narrowed list never
  // looks like missing friends (as My books' Returns)
  readonly outsideChips = computed((): OutsideChip[] => {
    const show = this.show();
    if (!show) return [];
    return [{ key: 'show', filter: 'Show', label: SHOW_LABELS[show] }];
  });

  // The friends narrowed by the card, the filter and the search (any part of the name),
  // sorted. Newest and oldest go by "Friends since".
  readonly shownFriends = computed((): FriendshipItem[] => {
    const friends = this.store.overview()?.friends ?? [];
    const p = this.params();
    const text = p.get('q')?.trim().toLowerCase();
    const show = this.show();
    const theyShare = p.get('theyShare');
    const rows = friends.filter(
      (f) =>
        this.passesShow(f, show) &&
        this.passesTheyShare(f, theyShare) &&
        (!text || f.friendUserName.toLowerCase().includes(text)),
    );
    const byName = (a: FriendshipItem, b: FriendshipItem) => byText(a.friendUserName, b.friendUserName);
    const since = (f: FriendshipItem) => f.acceptedAt ?? '';
    switch (p.get('sort') ?? SORT_NAME.value) {
      case SORT_NAME_DESC.value: return rows.sort((a, b) => byName(b, a));
      case SORT_NEWEST.value: return rows.sort((a, b) => since(b).localeCompare(since(a)) || byName(a, b));
      case SORT_OLDEST.value: return rows.sort((a, b) => since(a).localeCompare(since(b)) || byName(a, b));
      default: return rows.sort(byName);
    }
  });

  // Why the list is empty although there are friends: names the card, filter and/or search
  get noMatchMessage(): string {
    const p = this.params();
    const text = p.get('q')?.trim();
    const byName = text ? ` with "${text}" in their user name` : '';
    const theyShare = p.get('theyShare');
    switch (this.show()) {
      case 'shares-with-me': return `None of your friends${byName} shares their books with you yet.`;
      case 'my-ebooks': return `You don't share your e-books with any friend${byName} yet.`;
      case 'my-physical': return `You don't share your physical books with any friend${byName} yet.`;
    }
    if (theyShare === 'physical' || theyShare === 'ebooks') {
      return `None of your friends${byName} shares their ${theyShare === 'ebooks' ? 'e-books' : 'physical books'} with you yet.`;
    }
    return `None of your friends has "${text}" in their user name.`;
  }

  // How full a "Sharing my …" card's bar is, 0-100. At least a sliver when something is
  // shared, so 1 of 100 shows.
  barPercent(used: number, limit: number): number {
    if (limit <= 0 || used <= 0) return 0;
    return Math.min(100, Math.max(2, (used / limit) * 100));
  }

  // ---------- Friend cards: collapsed to a summary, "Sharing" opens the switches ----------
  // Kept by friendship id, so a card stays open through the reload after a change
  private openCards = new Set<number>();

  isOpen(friend: FriendshipItem): boolean {
    return this.openCards.has(friend.id);
  }

  toggleCard(friend: FriendshipItem): void {
    if (!this.openCards.delete(friend.id)) this.openCards.add(friend.id);
  }

  // The sentence behind one of the four icons, as tooltip and for screen readers,
  // e.g. "You share your physical books with boris.books" / "boris.books doesn't share their e-books with you"
  shareLabel(friend: FriendshipItem, side: 'mine' | 'theirs', kind: 'physical' | 'ebooks'): string {
    const name = friend.friendUserName;
    const what = kind === 'physical' ? 'physical books' : 'e-books';
    if (side === 'mine') {
      const on = kind === 'physical' ? friend.iSharePhysicalLibrary : friend.iShareEbooks;
      return on ? `You share your ${what} with ${name}` : `You don't share your ${what} with ${name}`;
    }
    const on = kind === 'physical' ? friend.friendSharesPhysicalLibrary : friend.friendSharesEbooks;
    return on ? `${name} shares their ${what} with you` : `${name} doesn't share their ${what} with you`;
  }

  // The switch waiting for the server, e.g. "12:ebooks", so it can't be clicked twice
  busySwitch: string | null = null;

  isBusy(friend: FriendshipItem, setting: SharingSetting): boolean {
    return this.busySwitch === `${friend.id}:${setting}`;
  }

  // Turns one of my sharing settings for this friend on or off, then reloads so the
  // switches and the "7 of 10" counts show what the server has
  setSharing(friend: FriendshipItem, setting: SharingSetting, input: HTMLInputElement): void {
    const on = input.checked;
    this.busySwitch = `${friend.id}:${setting}`;
    this.sharingError = null;
    this.friendsService.setSharing(friend.id, setting, on).subscribe({
      next: () => this.afterSharingChange(),
      error: (err: HttpErrorResponse) => {
        // The reloaded value is the same as before, so Angular won't move the switch back itself
        input.checked = !on;
        // Over the limit, the API's message names it ("…with 10 friends, which is the limit…")
        const message = err.error?.errorMessages?.[0] ?? "Couldn't change that setting. Please try again.";
        this.sharingError = { friendId: friend.id, message };
        this.afterSharingChange();
      },
    });
  }

  // The last refused change, shown on that friend's card until the next change
  sharingError: { friendId: number; message: string } | null = null;

  errorFor(friend: FriendshipItem): string | null {
    return this.sharingError?.friendId === friend.id ? this.sharingError.message : null;
  }

  private afterSharingChange(): void {
    this.busySwitch = null;
    this.store.load();
  }

  // ---------- Remove (from the ⋮ menu) ----------
  // Ends the friendship for both of us: the row goes, with all four settings
  async remove(friend: FriendshipItem): Promise<void> {
    const confirmed = await this.confirmDialog.confirm({
      title: `Remove ${friend.friendUserName}?`,
      message: 'Sharing stops both ways, and you can no longer see each other\'s books.',
      confirmLabel: 'Remove friend',
      danger: true,
      icon: 'person-dash',
    });
    if (!confirmed) return;
    this.sharingError = null;
    this.friendsService.remove(friend.id).subscribe({
      next: () => {
        this.toast.success(`${friend.friendUserName} is no longer your friend.`);
        this.store.load();
      },
      error: () => {
        this.toast.error(`Couldn't remove ${friend.friendUserName}. Please try again.`);
        this.store.load();
      },
    });
  }
}
