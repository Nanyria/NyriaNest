import { Component, ChangeDetectionStrategy, computed, inject } from '@angular/core';
import { RouterLink, RouterOutlet } from '@angular/router';
import { PageTab, PageTabsComponent } from '../../layout/page-tabs/page-tabs.component';
import { FriendsStore } from './friends.store';

// The Friends section (#84): the header, then the tabs on a card, as on My books:
// Friends (/friends, FriendsListComponent) and Requests (/friends/requests,
// FriendRequestsComponent). The overview is loaded here, once, into FriendsStore, which
// the tabs share; switching tab doesn't reload it. Finding new people is the Add friend
// dialog (add-friend-dialog), opened from the tabs.
@Component({
  selector: 'app-friends-page',
  standalone: true,
  templateUrl: './friends-page.component.html',
  styleUrls: ['./friends-page.component.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [RouterLink, RouterOutlet, PageTabsComponent],
  providers: [FriendsStore],
})
export class FriendsPageComponent {
  private store = inject(FriendsStore);

  constructor() {
    this.store.load();
  }

  get state(): 'loading' | 'error' | 'ready' {
    return this.store.state();
  }

  load(): void {
    this.store.load();
  }

  // Requests: amber with the received ones while there are any (they wait for my answer),
  // else plain with the ones I sent, as on My books' Requests tab
  readonly tabs = computed((): PageTab[] => {
    const o = this.store.overview();
    const received = o?.received.length ?? 0;
    const sent = o?.sent.length ?? 0;
    return [
      { label: 'Friends', icon: 'bi-people', route: '/friends', exact: true },
      { label: 'Requests', icon: 'bi-person-plus', route: '/friends/requests', count: received || sent, waiting: received > 0 },
    ];
  });
}
