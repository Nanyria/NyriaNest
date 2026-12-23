import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { UserLinkComponent } from '../../../layout/user-link/user-link.component';
import { FriendActionsService } from '../../../../Services/friend-actions.service';
import { FriendshipItem, FriendsOverview } from '../../../../Models/interfaces';
import { DEFAULT_PROFILE_PICTURE } from '../../../../Helpers/profile-pictures';
import { MenuDirective } from '../../../layout/menu/menu.directive';
import { FilterBarComponent, FilterDef, FilterOption, OutsideChip } from '../../../layout/filter-bar/filter-bar.component';
import { SORT_NAME, SORT_NAME_DESC, SORT_NEWEST, SORT_OLDEST, byText } from '../../../../Helpers/sort-options';
import { matchesText } from '../../../../Helpers/list-query';
import { FriendsStore, onAvatarError } from '../friends.store';
import { AddFriendDialogComponent } from '../add-friend-dialog/add-friend-dialog.component';
import { AddButtonComponent } from '../../../layout/add-button/add-button.component';
import { ScrollStripComponent } from '../../../layout/scroll-strip/scroll-strip.component';
import { FriendSharingComponent } from '../../friend-sharing/friend-sharing.component';
import { barPercent } from '../../../../Helpers/stat-bar';
import { FriendShow, SHOW_LABELS, toFriendShow } from '../friends-views';

// The Friends page's Friends tab (/friends): my friends and what I share with each (#84).
// Four cards (All friends, Shares with me, and the two sharing limits, which filter too),
// the shared filter bar (search, sort, They share with me), then the friend cards. The data is the Friends frame's FriendsStore.
@Component({
  selector: 'app-friends-list',
  standalone: true,
  templateUrl: './friends-list.component.html',
  styleUrls: ['./friends-list.component.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [DatePipe, NgTemplateOutlet, UserLinkComponent, MenuDirective, FilterBarComponent, AddFriendDialogComponent, AddButtonComponent, ScrollStripComponent, FriendSharingComponent],
})
export class FriendsListComponent {
  private store = inject(FriendsStore);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private actions = inject(FriendActionsService);
  readonly defaultPicture = DEFAULT_PROFILE_PICTURE;
  readonly onAvatarError = onAvatarError;

  // The Add friend card's dialog (the search for people) is open
  adding = false;

  get overview(): FriendsOverview | null {
    return this.store.overview();
  }

  // Until the overview is there, the cards show "–" and the list's place shows
  // "Loading friends…" or the error with Try again (#207)
  get state(): 'loading' | 'error' | 'ready' {
    return this.store.state();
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
    return toFriendShow(this.params().get('show'));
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

  // The numbers on the first two cards; the two "… I share" cards show the overview's
  // "7 / 10" (used of the limit, ADR 0005). All count friends, not books.
  readonly counts = computed(() => {
    const friends = this.store.overview()?.friends ?? [];
    return {
      all: friends.length,
      sharesWithMe: friends.filter((f) => this.passesShow(f, 'shares-with-me')).length,
    };
  });

  // Each card's pill on wide screens (#214), its label being hidden there; "–" while loading
  readonly tips = computed(() => {
    const o = this.store.overview();
    const c = this.counts();
    const n = (value: number) => (o ? `${value}` : '–');
    const of = (used: number | undefined, limit: number | undefined) => (o ? `${used} of ${limit}` : '–');
    return {
      all: `All friends: ${n(c.all)}`,
      sharesWithMe: `Friends who share with me: ${n(c.sharesWithMe)}`,
      ebooks: `Friends I share e-books with: ${of(o?.ebooksUsed, o?.ebooksLimit)}`,
      physical: `Friends I share books with: ${of(o?.physicalLibraryUsed, o?.physicalLibraryLimit)}`,
    };
  });

  // The ornament between a card's picture and its number (wide screens only)
  readonly divider = '/assets/images/button-logos/ornament.webp';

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
    const show = this.show();
    const theyShare = p.get('theyShare');
    const rows = friends.filter(
      (f) =>
        this.passesShow(f, show) &&
        this.passesTheyShare(f, theyShare) &&
        matchesText(p.get('q'), f.friendUserName),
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

  // How full a "… I share" card's bar is, 0-100 (shared with My owned books, #87)
  readonly barPercent = barPercent;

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

  // The switches are app-friend-sharing (shared with the user page, #144); after a change
  // reload, so the switches and the "7 of 10" counts show what the server has
  reload(): void {
    this.store.load();
  }

  // ---------- Remove (from the ⋮ menu) ----------
  // The confirm and the toasts are the FriendActionsService's (shared with the user page, #144)
  remove(friend: FriendshipItem): void {
    this.actions.remove(friend.id, friend.friendUserName).subscribe(() => this.store.load());
  }
}
