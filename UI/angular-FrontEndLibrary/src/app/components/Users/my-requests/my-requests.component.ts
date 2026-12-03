import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { BehaviorSubject, Observable, forkJoin, of } from 'rxjs';
import { catchError, map, startWith, switchMap } from 'rxjs/operators';
import { ApiResponse, BorrowRequest, MyReservation } from '../../../Models/interfaces';
import { BorrowRequestsService } from '../../../Services/borrow-requests.service';
import { UserActionsService } from '../../../Services/user-actions.service';
import { AuthService } from '../../../Services/auth.service';
import { ToastService } from '../../../Services/toast.service';
import { ConfirmService } from '../../../Services/confirm.service';
import { formatDay, formatMoment } from '../../../Helpers/loan-dates';
import { MyBooksCountsService } from '../../../Services/my-books-counts.service';

// One row: an open request (the book was free when I asked) or a reservation (it was
// lent out). To the friend both are "Requested": when the book is free, the owner
// chooses between everyone who asked, so there's no place in line to show.
export interface RequestRow {
  kind: 'request' | 'reservation';
  id: number;            // the request's id, or the reservation's
  bookId: number;
  title: string;
  author: string;
  cover: string | null;
  owner: string | null;  // null for a shared-library book (only reservations)
  waitingSince: string;
  expectedBack: string | null;
}

type ViewState =
  | { kind: 'loading' }
  | { kind: 'error' }
  | { kind: 'ready'; rows: RequestRow[] };

const fromRequest = (r: BorrowRequest): RequestRow => ({
  kind: 'request',
  id: r.id,
  bookId: r.bookId,
  title: r.bookTitle,
  author: r.bookAuthor,
  cover: r.coverImagePath,
  owner: r.ownerUserName,
  waitingSince: r.requestedAt,
  expectedBack: null,
});

const fromReservation = (r: MyReservation): RequestRow => ({
  kind: 'reservation',
  id: r.id,
  bookId: r.bookId,
  title: r.book.title,
  author: r.book.author,
  cover: r.book.coverImagePath,
  owner: r.ownerUserName,
  waitingSince: r.reservationDate,
  expectedBack: r.expectedBackDate,
});

// Longest waiting first, as the owner sees them. ISO dates sort correctly as text.
const longestWaitingFirst = (rows: RequestRow[]) =>
  [...rows].sort((a, b) => a.waitingSince.localeCompare(b.waitingSince) || a.bookId - b.bookId);

const resultOf = <T,>(res: ApiResponse<T[]>): T[] => {
  if (!res.isSuccess) throw new Error('not loaded');
  return res.result ?? [];
};

// My requests (#85 10a): the books I've asked friends to lend me, both kinds in one
// list, with Withdraw. Replaces the old My reservations page.
@Component({
  selector: 'app-my-requests',
  standalone: true,
  templateUrl: './my-requests.component.html',
  styleUrls: ['./my-requests.component.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [RouterLink],
})
export class MyRequestsComponent {
  private borrowRequests = inject(BorrowRequestsService);
  private userActions = inject(UserActionsService);
  private authService = inject(AuthService);
  private toast = inject(ToastService);
  private confirmDialog = inject(ConfirmService);
  private counts = inject(MyBooksCountsService);
  private refresh$ = new BehaviorSubject<void>(undefined);

  readonly fallbackCover = 'assets/images/book-covers/BrownBook.svg';
  readonly formatMoment = formatMoment;

  readonly state = toSignal(
    this.refresh$.pipe(
      switchMap(() =>
        forkJoin({
          requests: this.borrowRequests.getMine().pipe(map(resultOf)),
          reservations: (this.userActions.getReservedBooks() as Observable<ApiResponse<MyReservation[]>>).pipe(map(resultOf)),
        }).pipe(
          map(({ requests, reservations }): ViewState => ({
            kind: 'ready',
            rows: longestWaitingFirst([...requests.map(fromRequest), ...reservations.map(fromReservation)]),
          })),
          catchError(() => of<ViewState>({ kind: 'error' })),
          startWith<ViewState>({ kind: 'loading' }),
        ),
      ),
    ),
    { initialValue: { kind: 'loading' } as ViewState },
  );

  retry() {
    this.refresh$.next();
  }

  // A shared-library book is reserved in the old sense; everything else is a request
  tagLabel(r: RequestRow): string {
    return r.owner ? 'Requested' : 'Reserved';
  }

  statusDetail(r: RequestRow): string {
    if (r.kind === 'request') return `waiting for ${r.owner} to answer`;
    const back = r.expectedBack ? `, expected back ${formatDay(r.expectedBack)}` : '';
    return r.owner
      ? `lent out${back} · ${r.owner} chooses when it's back`
      : `checked out${back}`;
  }

  // Withdrawing gives up the time waited, so it asks first (as in the Library)
  async withdraw(r: RequestRow) {
    const confirmed = await this.confirmDialog.confirm({
      title: 'Withdraw your request?',
      message: r.owner
        ? `${r.owner} won't be asked to lend you "${r.title}", and the time you've waited is lost. You can ask again later.`
        : `"${r.title}" won't be held for you, and the time you've waited is lost. You can ask again later.`,
      confirmLabel: 'Withdraw request',
      cancelLabel: 'Keep request',
      danger: true,
      icon: 'x-circle',
    });
    if (!confirmed) return;

    const action: Observable<unknown> =
      r.kind === 'request'
        ? this.borrowRequests.cancel(r.id)
        : this.userActions.unreserveBook(String(r.bookId));
    action.subscribe({
      next: () => {
        this.toast.success(`Your request for "${r.title}" was withdrawn.`, 'x-circle');
        this.authService.refreshCurrentUser();
        this.counts.refresh(); // the Requests tab's count
        this.refresh$.next();
      },
      error: (err) => {
        const reason: string | undefined = err?.error?.errorMessages?.[0];
        const failure = `Couldn't withdraw your request for "${r.title}".`;
        this.toast.error(reason ? `${failure} ${reason}` : failure);
      },
    });
  }
}
