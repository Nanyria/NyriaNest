import { Component, ChangeDetectionStrategy, computed, inject } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { RouterLink, RouterOutlet } from '@angular/router';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { catchError, debounceTime, distinctUntilChanged, map, of, switchMap, tap } from 'rxjs';
import { FriendsService } from '../../../Services/friends.service';
import { FriendshipItem, FriendsOverview, UserSearchResult } from '../../../Models/interfaces';
import { DEFAULT_PROFILE_PICTURE } from '../../../Helpers/profile-pictures';
import { FriendshipStatus } from '../../../Helpers/Enums/enum';
import { ToastService } from '../../../Services/toast.service';
import { PageTab, PageTabsComponent } from '../../layout/page-tabs/page-tabs.component';
import { FriendsStore, onAvatarError } from './friends.store';

// One row in the search results: a friend, a request either way, or someone new
interface SearchRow {
  key: string; // user id
  userName: string;
  picture: string | null;
  kind: 'friend' | 'received' | 'sent' | 'stranger';
  friendship?: FriendshipItem; // not for strangers
}

// The Friends section (#84): the header with the search for people, then the tabs on a
// card, as on My books: Friends (/friends, FriendsListComponent) and Requests
// (/friends/requests, FriendRequestsComponent). The overview is loaded here, once, into
// FriendsStore, which the tabs share; switching tab doesn't reload it.
@Component({
  selector: 'app-friends-page',
  standalone: true,
  templateUrl: './friends-page.component.html',
  styleUrls: ['./friends-page.component.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [RouterLink, RouterOutlet, ReactiveFormsModule, PageTabsComponent],
  providers: [FriendsStore],
})
export class FriendsPageComponent {
  private store = inject(FriendsStore);
  private friendsService = inject(FriendsService);
  private toast = inject(ToastService);
  readonly defaultPicture = DEFAULT_PROFILE_PICTURE;
  readonly onAvatarError = onAvatarError;

  constructor() {
    this.store.load();
    this.listenToSearch();
  }

  get state(): 'loading' | 'error' | 'ready' {
    return this.store.state();
  }

  get overview(): FriendsOverview | null {
    return this.store.overview();
  }

  load(): void {
    this.store.load();
  }

  // ---------- The tabs ----------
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

  // ---------- Search for friends: one bar for friends, requests and new people ----------
  // Friends and open requests come from the overview (the API search leaves them out);
  // everyone else comes from the API. ("Your friends" has its own search, in the filter bar.)
  readonly minSearchLength = 2;
  readonly search = new FormControl('', { nonNullable: true });
  // State of the API part only: known people show at once
  searchState: 'idle' | 'loading' | 'ready' | 'error' = 'idle';
  private strangers: UserSearchResult[] = [];

  // The text being searched for, after the pause in typing; '' below the minimum
  searchTerm = '';

  // Same rule as the API: user name starts with the text, any case
  private matches(userName: string): boolean {
    return userName.toLowerCase().startsWith(this.searchTerm.toLowerCase());
  }

  // Everyone the search found, by name. Built from the overview each time, so a reload
  // after Accept (or later Add) moves the person to their new status.
  get searchResults(): SearchRow[] {
    const o = this.overview;
    if (!this.searchTerm || !o) return [];
    const known = (items: FriendshipItem[], kind: SearchRow['kind']): SearchRow[] =>
      items.filter((f) => this.matches(f.friendUserName)).map((f) => ({
        key: f.friendUserId,
        userName: f.friendUserName,
        picture: f.friendProfilePictureUrl,
        kind,
        friendship: f,
      }));
    const rows = [
      ...known(o.friends, 'friend'),
      ...known(o.received, 'received'),
      ...known(o.sent, 'sent'),
      ...this.strangers.map((u): SearchRow => ({ key: u.userId, userName: u.userName, picture: null, kind: 'stranger' })),
    ];
    return rows.sort((a, b) => a.userName.localeCompare(b.userName));
  }

  // The dropdown under the header's search field: open while the search has focus and
  // something is typed; Escape or leaving the search (click or Tab elsewhere) closes it
  searchOpen = false;

  get showSearchPanel(): boolean {
    return this.searchOpen && this.search.value.trim().length > 0;
  }

  openSearch(): void {
    this.searchOpen = true;
  }

  closeSearch(): void {
    this.searchOpen = false;
  }

  // Focus moving to something inside the search (e.g. an Accept button) keeps it open
  onSearchFocusOut(event: FocusEvent): void {
    const wrapper = event.currentTarget as HTMLElement;
    if (!wrapper.contains(event.relatedTarget as Node | null)) this.closeSearch();
  }

  // Accept a request from the search results
  get busyRequest(): number | null {
    return this.store.busyRequest();
  }

  accept(request: FriendshipItem): void {
    this.store.accept(request);
  }

  // ---------- Add: send a friend request to someone new from the search results ----------
  // The user waiting for the server, so the button can't be clicked twice
  busyAdd: string | null = null;

  addFriend(row: SearchRow, searchInput: HTMLInputElement): void {
    // The button is disabled now and goes away after the reload: move the focus back to the
    // search first, so the dropdown stays open and Esc / clicking outside still close it
    searchInput.focus();
    this.busyAdd = row.key;
    this.friendsService.sendRequest(row.userName).subscribe({
      next: (res) => {
        // If they had asked us in the meantime, the server accepts their request instead
        // (one row per pair); the reload then shows them as "✓ Friends"
        const nowFriends = res.result?.status === FriendshipStatus.Accepted;
        this.toast.success(nowFriends
          ? `You're now friends with ${row.userName}.`
          : `Friend request sent to ${row.userName}.`);
        this.reloadAfterAdd(row);
      },
      error: (err: HttpErrorResponse) => {
        // The API says why when it knows (e.g. the user no longer exists); a generic text otherwise
        const message = err.error?.errorMessages?.[0];
        this.toast.error(message ?? `Couldn't send a friend request to ${row.userName}. Please try again.`);
        // The API answered, so the search row is out of date ("already sent", "already friends",
        // no such user): reload so it shows what's true now. Without an answer (server down)
        // a reload would only fail too, so keep the row and let the user try again.
        if (message) this.reloadAfterAdd(row);
        else this.busyAdd = null;
      },
    });
  }

  // Once the overview has them, the person shows from the overview ("Request sent", "✓ Friends"),
  // so they leave the API results at that same moment: no gap where the row disappears.
  // Someone the server doesn't know simply drops out of the results.
  private reloadAfterAdd(row: SearchRow): void {
    this.store.load(() => {
      this.strangers = this.strangers.filter((u) => u.userId !== row.key);
      this.busyAdd = null;
    });
  }

  // Waits for a pause in typing; switchMap drops an older answer when a newer search starts
  private listenToSearch(): void {
    this.search.valueChanges
      .pipe(
        map((text) => text.trim()),
        debounceTime(300),
        distinctUntilChanged(),
        tap((text) => {
          const searching = text.length >= this.minSearchLength;
          this.searchTerm = searching ? text : '';
          this.strangers = [];
          this.searchState = searching ? 'loading' : 'idle';
        }),
        switchMap((text) => {
          if (text.length < this.minSearchLength) return of(null);
          return this.friendsService.search(text).pipe(
            map((response) => response.result ?? []),
            catchError(() => of('error' as const)),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe((results) => {
        if (results === 'error') {
          this.searchState = 'error';
        } else if (results !== null) {
          this.strangers = results;
          this.searchState = 'ready';
        }
      });
  }
}
