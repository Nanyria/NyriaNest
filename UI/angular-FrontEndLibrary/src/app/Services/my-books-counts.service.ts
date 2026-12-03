import { Injectable, inject, signal } from '@angular/core';
import { Observable, forkJoin, of } from 'rxjs';
import { catchError, map } from 'rxjs/operators';
import { BorrowRequestsService } from './borrow-requests.service';
import { UserActionsService } from './user-actions.service';

const countOf = (res: { isSuccess?: boolean; result?: unknown[] } | null): number | null =>
  res?.isSuccess && Array.isArray(res.result) ? res.result.length : null;

// The counts on the My books tabs (#85 10b): my current loans, and my requests
// (open requests + reservations, as the Requests page lists them). null = not
// known (still loading, or the call failed): the tab then shows no count.
// Pages that change them (withdrawing, reporting a return) call refresh().
@Injectable({ providedIn: 'root' })
export class MyBooksCountsService {
  private borrowRequests = inject(BorrowRequestsService);
  private userActions = inject(UserActionsService);

  readonly loans = signal<number | null>(null);
  readonly requests = signal<number | null>(null);

  refresh() {
    const quietly = <T,>(obs: Observable<T>) => obs.pipe(catchError(() => of(null)));
    forkJoin({
      loans: quietly(this.userActions.getBorrowedBooks()),
      requests: quietly(this.borrowRequests.getMine()),
      reservations: quietly(this.userActions.getReservedBooks()),
    })
      .pipe(
        map(({ loans, requests, reservations }) => {
          const r = countOf(requests);
          const q = countOf(reservations);
          return { loans: countOf(loans), requests: r === null || q === null ? null : r + q };
        }),
      )
      .subscribe(({ loans, requests }) => {
        this.loans.set(loans);
        this.requests.set(requests);
      });
  }
}
