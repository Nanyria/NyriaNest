import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { UserLinkComponent } from '../../../layout/user-link/user-link.component';
import { DatePipe } from '@angular/common';
import { FriendshipItem } from '../../../../Models/interfaces';
import { DEFAULT_PROFILE_PICTURE } from '../../../../Helpers/profile-pictures';
import { FriendsStore, RequestRow, onAvatarError } from '../friends.store';
import { AddFriendDialogComponent } from '../add-friend-dialog/add-friend-dialog.component';
import { AddButtonComponent } from '../../../layout/add-button/add-button.component';

/** The cards above the requests (?view=): All (no param), Received, Sent */
type RequestView = 'received' | 'sent';

// The Friends page's Requests tab (/friends/requests): the cards from My books' Requests
// (All, Received, Sent, each filtering) plus Add friend, then the requests, two per row:
// received first (they need an answer), then the ones I sent. The data and the answers
// are the Friends frame's FriendsStore.
@Component({
  selector: 'app-friend-requests',
  standalone: true,
  templateUrl: './friend-requests.component.html',
  styleUrls: ['./friend-requests.component.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [DatePipe, UserLinkComponent, AddFriendDialogComponent, AddButtonComponent],
})
export class FriendRequestsComponent {
  private store = inject(FriendsStore);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  readonly defaultPicture = DEFAULT_PROFILE_PICTURE;
  readonly onAvatarError = onAvatarError;

  get requestRows(): RequestRow[] {
    return this.store.requestRows();
  }

  // Until the overview is there, the cards show "–" and the requests' place shows
  // "Loading friend requests…" or the error with Try again (#207), as on the Friends tab
  get loaded(): boolean {
    return this.store.overview() !== null;
  }

  get state(): 'loading' | 'error' | 'ready' {
    return this.store.state();
  }

  reload(): void {
    this.store.load();
  }

  // ---------- The cards: the view is in the URL (?view=), so refresh and Back keep it ----------
  private params = toSignal(this.route.queryParamMap, { initialValue: this.route.snapshot.queryParamMap });

  readonly view = computed((): RequestView | null => {
    const value = this.params().get('view');
    return value === 'received' || value === 'sent' ? value : null;
  });

  readonly counts = computed(() => {
    const o = this.store.overview();
    const received = o?.received.length ?? 0;
    const sent = o?.sent.length ?? 0;
    return { all: received + sent, received, sent };
  });

  /** A card pressed again shows all requests */
  showView(view: RequestView | null): void {
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { view: view === this.view() ? null : view },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  // The requests the card leaves
  get shownRows(): RequestRow[] {
    const view = this.view();
    if (!view) return this.requestRows;
    return this.requestRows.filter((row) => row.received === (view === 'received'));
  }

  // Why the list is empty: nothing at all, or nothing of the card's kind
  get emptyMessage(): string {
    switch (this.view()) {
      case 'received': return 'No one has asked to be your friend right now.';
      case 'sent': return 'You have no requests waiting for an answer.';
      default: return 'No friend requests right now. Use Add friend to find people.';
    }
  }

  // The Add friend card's dialog (the search for people) is open
  adding = false;

  get busyRequest(): number | null {
    return this.store.busyRequest();
  }

  accept(request: FriendshipItem): void {
    this.store.accept(request);
  }

  decline(request: FriendshipItem): void {
    this.store.decline(request);
  }

  cancel(request: FriendshipItem): void {
    this.store.cancel(request);
  }
}
