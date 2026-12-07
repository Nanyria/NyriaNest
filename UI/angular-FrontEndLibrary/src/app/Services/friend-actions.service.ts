import { Injectable, inject } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { EMPTY, Observable, catchError, from, map, of, switchMap, tap } from 'rxjs';
import { FriendsService } from './friends.service';
import { ConfirmService } from './confirm.service';
import { ToastService } from './toast.service';
import { FriendshipStatus } from '../Helpers/Enums/enum';

// What can be done with a friend or a request, with the confirm and the toasts (#84), shared
// by the Friends page and the user page (#144). Each call emits once when the server has
// answered, true when it worked and false when not, and never errors: either way the caller
// reloads what it shows. Remove emits nothing when the confirm is cancelled.
@Injectable({ providedIn: 'root' })
export class FriendActionsService {
  private friendsService = inject(FriendsService);
  private confirmDialog = inject(ConfirmService);
  private toast = inject(ToastService);

  // If they had asked me in the meantime, the server accepts their request instead (one row per pair)
  send(userName: string): Observable<boolean> {
    return this.friendsService.sendRequest(userName).pipe(
      tap((res) => this.toast.success(res.result?.status === FriendshipStatus.Accepted
        ? `You're now friends with ${userName}.`
        : `Friend request sent to ${userName}.`)),
      map(() => true),
      catchError((err: HttpErrorResponse) => {
        // The API says why when it knows (e.g. already friends); a generic text otherwise
        this.toast.error(err.error?.errorMessages?.[0] ?? `Couldn't send a friend request to ${userName}. Please try again.`);
        return of(false);
      }),
    );
  }

  accept(id: number, userName: string): Observable<boolean> {
    return this.answer(this.friendsService.accept(id),
      `You and ${userName} are now friends.`,
      `Couldn't accept the request from ${userName}. Please try again.`);
  }

  decline(id: number, userName: string): Observable<boolean> {
    return this.answer(this.friendsService.decline(id),
      `Request from ${userName} declined.`,
      `Couldn't decline the request from ${userName}. Please try again.`);
  }

  cancel(id: number, userName: string): Observable<boolean> {
    return this.answer(this.friendsService.cancel(id),
      `Request to ${userName} cancelled.`,
      `Couldn't cancel the request to ${userName}. Please try again.`);
  }

  // Ends the friendship for both of us: the row goes, with all four settings
  remove(id: number, userName: string): Observable<boolean> {
    const confirmed = this.confirmDialog.confirm({
      title: `Remove ${userName}?`,
      message: 'Sharing stops both ways, and you can no longer see each other\'s books.',
      confirmLabel: 'Remove friend',
      danger: true,
      icon: 'person-dash',
    });
    return from(confirmed).pipe(
      switchMap((ok) => ok
        ? this.answer(this.friendsService.remove(id),
            `${userName} is no longer your friend.`,
            `Couldn't remove ${userName}. Please try again.`)
        : EMPTY),
    );
  }

  // A toast either way (e.g. the other person may have cancelled meanwhile, which gives a 404)
  private answer(call: Observable<unknown>, done: string, failed: string): Observable<boolean> {
    return call.pipe(
      tap(() => this.toast.success(done)),
      map(() => true),
      catchError(() => {
        this.toast.error(failed);
        return of(false);
      }),
    );
  }
}
