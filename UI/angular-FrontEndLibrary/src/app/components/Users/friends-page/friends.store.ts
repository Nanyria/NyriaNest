import { Injectable, computed, inject, signal } from '@angular/core';
import { Observable } from 'rxjs';
import { FriendsService } from '../../../Services/friends.service';
import { FriendshipItem, FriendsOverview } from '../../../Models/interfaces';
import { DEFAULT_PROFILE_PICTURE } from '../../../Helpers/profile-pictures';
import { ToastService } from '../../../Services/toast.service';

/** A friend request in the Requests tab: received ones need my answer */
export interface RequestRow {
  item: FriendshipItem;
  received: boolean;
}

/** A picture that can't be loaded (e.g. a deleted upload) falls back to the default, like the topbar */
export function onAvatarError(event: Event): void {
  const img = event.target as HTMLImageElement;
  if (!img.src.endsWith(DEFAULT_PROFILE_PICTURE)) img.src = DEFAULT_PROFILE_PICTURE;
}

// What the Friends pages share (#84): friends and friend requests from one overview
// call, loaded again after each change so the "7 of 10" counts always match the server.
// Provided by the Friends frame (FriendsPageComponent), so the header's search and the
// two tabs (Friends, Requests) share one copy, and switching tab doesn't reload it.
@Injectable()
export class FriendsStore {
  private friendsService = inject(FriendsService);
  private toast = inject(ToastService);

  readonly overview = signal<FriendsOverview | null>(null);
  readonly state = signal<'loading' | 'error' | 'ready'>('loading');

  // Only the first load shows "Loading…"; reloads after a change keep the page in place
  // afterLoad: runs once the new overview is in (e.g. to update the search results at the same moment)
  load(afterLoad?: () => void): void {
    if (!this.overview()) this.state.set('loading');
    this.friendsService.getOverview().subscribe({
      next: (response) => {
        this.overview.set(response.result);
        this.state.set('ready');
        afterLoad?.();
      },
      error: () => this.state.set('error'),
    });
  }

  // ---------- Requests: answered in the Requests tab, and Accept in the header's search ----------
  // Received first (they need an answer), then sent
  readonly requestRows = computed((): RequestRow[] => {
    const o = this.overview();
    if (!o) return [];
    return [
      ...o.received.map((item) => ({ item, received: true })),
      ...o.sent.map((item) => ({ item, received: false })),
    ];
  });

  // The request waiting for the server, so its buttons can't be clicked twice
  readonly busyRequest = signal<number | null>(null);

  accept(request: FriendshipItem): void {
    this.answer(request, this.friendsService.accept(request.id),
      `You and ${request.friendUserName} are now friends.`,
      `Couldn't accept the request from ${request.friendUserName}. Please try again.`);
  }

  decline(request: FriendshipItem): void {
    this.answer(request, this.friendsService.decline(request.id),
      `Request from ${request.friendUserName} declined.`,
      `Couldn't decline the request from ${request.friendUserName}. Please try again.`);
  }

  cancel(request: FriendshipItem): void {
    this.answer(request, this.friendsService.cancel(request.id),
      `Request to ${request.friendUserName} cancelled.`,
      `Couldn't cancel the request to ${request.friendUserName}. Please try again.`);
  }

  // Accept, decline and cancel all end the same way: a toast, then a reload
  // (e.g. the other person may have cancelled meanwhile, which gives a 404)
  private answer(request: FriendshipItem, call: Observable<unknown>, done: string, failed: string): void {
    this.busyRequest.set(request.id);
    call.subscribe({
      next: () => {
        this.busyRequest.set(null);
        this.toast.success(done);
        this.load();
      },
      error: () => {
        this.busyRequest.set(null);
        this.toast.error(failed);
        this.load();
      },
    });
  }
}
