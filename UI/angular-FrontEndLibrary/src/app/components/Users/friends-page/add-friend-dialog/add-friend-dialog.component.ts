import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  afterNextRender,
  inject,
  output,
  viewChild,
} from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { catchError, debounceTime, distinctUntilChanged, map, of, switchMap, tap } from 'rxjs';
import { FriendsService } from '../../../../Services/friends.service';
import { FriendshipItem, UserSearchResult } from '../../../../Models/interfaces';
import { DEFAULT_PROFILE_PICTURE } from '../../../../Helpers/profile-pictures';
import { FriendshipStatus } from '../../../../Helpers/Enums/enum';
import { ToastService } from '../../../../Services/toast.service';
import { FriendsStore, onAvatarError } from '../friends.store';

// One row in the search results: a friend, a request either way, or someone new
interface SearchRow {
  key: string; // user id
  userName: string;
  picture: string | null;
  kind: 'friend' | 'received' | 'sent' | 'stranger';
  friendship?: FriendshipItem; // not for strangers
}

// "Add a friend": a search for people by user name, with suggestions as you type (#84).
// Opened by rendering it, from the Friends tab's Add friend card and the Requests tab;
// tells the page it closed through "closed". It stays open after Add, so several people
// can be asked in a row. The card is the confirm dialog's (its CSS is shared).
@Component({
  selector: 'app-add-friend-dialog',
  standalone: true,
  templateUrl: './add-friend-dialog.component.html',
  styleUrls: ['../../../layout/confirm-dialog/confirm-dialog.component.css', './add-friend-dialog.component.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [ReactiveFormsModule],
})
export class AddFriendDialogComponent {
  private dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private searchInput = viewChild.required<ElementRef<HTMLInputElement>>('searchInput');
  private store = inject(FriendsStore);
  private friendsService = inject(FriendsService);
  private toast = inject(ToastService);

  readonly closed = output<void>();
  readonly defaultPicture = DEFAULT_PROFILE_PICTURE;
  readonly onAvatarError = onAvatarError;

  constructor() {
    afterNextRender(() => this.dialog().nativeElement.showModal());
    this.listenToSearch();
  }

  // ---------- The search: friends and open requests from the overview (the API search
  // leaves them out), everyone else from the API ----------
  readonly minSearchLength = 2;
  readonly search = new FormControl('', { nonNullable: true });
  // The text being searched for, after the pause in typing; '' below the minimum
  searchTerm = '';
  // State of the API part only: known people show at once
  searchState: 'idle' | 'loading' | 'ready' | 'error' = 'idle';
  private strangers: UserSearchResult[] = [];

  // Same rule as the API: user name starts with the text, any case
  private matches(userName: string): boolean {
    return userName.toLowerCase().startsWith(this.searchTerm.toLowerCase());
  }

  // Everyone the search found, by name. Built from the overview each time, so a reload
  // after Accept or Add moves the person to their new status.
  get searchResults(): SearchRow[] {
    const o = this.store.overview();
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

  // ---------- Accept a request that's in the results ----------
  get busyRequest(): number | null {
    return this.store.busyRequest();
  }

  accept(request: FriendshipItem): void {
    this.store.accept(request);
  }

  // ---------- Add: send a friend request to someone new ----------
  // The user waiting for the server, so the button can't be clicked twice
  busyAdd: string | null = null;

  addFriend(row: SearchRow): void {
    // The button is disabled now and goes away after the reload: move the focus back to
    // the search first, so it isn't lost and the next name can be typed at once
    this.searchInput().nativeElement.focus();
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
        // The API answered, so the row is out of date ("already sent", "already friends",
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

  // ---------- Closing ----------
  private finished = false;

  // Tells the page once, however the dialog was closed (Done, Esc, backdrop)
  close(): void {
    if (this.finished) return;
    this.finished = true;
    const dialog = this.dialog().nativeElement;
    if (dialog.open) dialog.close();
    this.closed.emit();
  }

  // Esc closes the native dialog by itself
  onNativeClose(): void {
    this.close();
  }

  // The content fills the dialog, so a click on the dialog itself is the backdrop
  onClick(event: MouseEvent): void {
    if (event.target === this.dialog().nativeElement) this.close();
  }
}
