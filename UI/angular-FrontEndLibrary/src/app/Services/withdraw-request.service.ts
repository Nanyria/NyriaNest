import { Injectable, inject } from '@angular/core';
import { Observable, firstValueFrom } from 'rxjs';
import { BorrowRequestsService } from './borrow-requests.service';
import { UserActionsService } from './user-actions.service';
import { ConfirmService } from './confirm.service';
import { ToastService } from './toast.service';
import { AuthService } from './auth.service';
import { MyBooksCountsService } from './my-books-counts.service';

/** The request to withdraw: an open borrow request (requestId), or else a reservation (bookId) */
export interface WithdrawTarget {
  title: string;
  owner: string | null;         // null for a shared-library book
  requestId: number | null;
  bookId: number | string;
}

// Withdrawing a request (#85), from the Library popup and the Requests page alike.
// To the friend it's one thing; the API still has two kinds, so this picks the endpoint:
// cancel for an open request (the book was free), unreserve for a reservation (it was lent).
// It gives up the time waited ("waiting since"), so it asks first. Says how it went in a
// toast, and refreshes what depends on it (the current user, the My books tabs' counts).
@Injectable({ providedIn: 'root' })
export class WithdrawRequestService {
  private borrowRequests = inject(BorrowRequestsService);
  private userActions = inject(UserActionsService);
  private confirmDialog = inject(ConfirmService);
  private toast = inject(ToastService);
  private authService = inject(AuthService);
  private counts = inject(MyBooksCountsService);

  /** true when it was withdrawn; false when the user kept it or it failed (a toast says why) */
  async withdraw(t: WithdrawTarget): Promise<boolean> {
    const confirmed = await this.confirmDialog.confirm({
      title: 'Withdraw your request?',
      message: t.owner
        ? `${t.owner} won't be asked to lend you "${t.title}", and the time you've waited is lost. You can ask again later.`
        : `"${t.title}" won't be held for you, and the time you've waited is lost. You can ask again later.`,
      confirmLabel: 'Withdraw request',
      cancelLabel: 'Keep request',
      danger: true,
      icon: 'x-circle',
    });
    if (!confirmed) return false;

    const action: Observable<unknown> =
      t.requestId != null ? this.borrowRequests.cancel(t.requestId) : this.userActions.unreserveBook(String(t.bookId));
    try {
      await firstValueFrom(action);
    } catch (err: any) {
      const reason: string | undefined = err?.error?.errorMessages?.[0];
      const failure = `Couldn't withdraw your request for "${t.title}".`;
      this.toast.error(reason ? `${failure} ${reason}` : failure);
      return false;
    }
    this.toast.success(`Your request for "${t.title}" was withdrawn.`, 'x-circle');
    this.authService.refreshCurrentUser();
    this.counts.refresh();
    return true;
  }
}
