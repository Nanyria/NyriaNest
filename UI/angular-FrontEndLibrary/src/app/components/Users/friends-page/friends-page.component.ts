import { Component, ChangeDetectionStrategy, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterOutlet } from '@angular/router';
import { filter, map } from 'rxjs/operators';
import { PageTab, PageTabsComponent } from '../../layout/page-tabs/page-tabs.component';
import { FriendsStore } from './friends.store';
import { friendsCrumbs } from './friends-views';
import { AddButtonComponent } from '../../layout/add-button/add-button.component';
import { AddFriendDialogComponent } from './add-friend-dialog/add-friend-dialog.component';

// The Friends section (#84): the header, then the tabs on a card, as on My books:
// Friends (/friends, FriendsListComponent) and Requests (/friends/requests,
// FriendRequestsComponent). The overview is loaded here, once, into FriendsStore, which
// the tabs share; switching tab doesn't reload it. Finding new people is the Add friend
// dialog (add-friend-dialog), opened from the round button at the tab row's end (#214).
@Component({
  selector: 'app-friends-page',
  standalone: true,
  templateUrl: './friends-page.component.html',
  styleUrls: ['./friends-page.component.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [RouterLink, RouterOutlet, PageTabsComponent, AddButtonComponent, AddFriendDialogComponent],
  providers: [FriendsStore],
})
export class FriendsPageComponent {
  private store = inject(FriendsStore);
  private router = inject(Router);

  // The Add friend dialog (the search for people) is open
  adding = false;

  constructor() {
    this.store.load();
  }

  // The breadcrumb after "Home / Friends" and the title, its last step, following the tab
  // and the card that's on (#214): "All friends", "E-books I share", "Requests / Received"
  readonly crumbs = toSignal(
    this.router.events.pipe(
      filter((e) => e instanceof NavigationEnd),
      map(() => friendsCrumbs(this.router)),
    ),
    { initialValue: friendsCrumbs(this.router) },
  );

  // Requests: amber with the received ones while there are any (they wait for my answer),
  // else plain with the ones I sent, as on My books' Requests tab; its drawn envelope too,
  // open while requests wait (#208, #214)
  readonly tabs = computed((): PageTab[] => {
    const o = this.store.overview();
    const received = o?.received.length ?? 0;
    const sent = o?.sent.length ?? 0;
    return [
      { label: 'Friends', icon: 'bi-people', route: '/friends', exact: true },
      { label: 'Requests', icon: received > 0 ? 'nn-icon-requests-open' : 'nn-icon-requests', route: '/friends/requests', count: received || sent, waiting: received > 0 },
    ];
  });
}
