import { Injectable, inject, signal } from '@angular/core';
import { Observable, forkJoin, of } from 'rxjs';
import { catchError, map } from 'rxjs/operators';
import { BorrowRequestsService } from './borrow-requests.service';
import { UserActionsService } from './user-actions.service';
import { MyBooksService } from './my-books.service';
import { isExtensionToAnswer, isReturnToConfirm } from '../Helpers/owned-books';

const countOf = (res: { isSuccess?: boolean; result?: unknown[] } | null): number | null =>
  res?.isSuccess && Array.isArray(res.result) ? res.result.length : null;

// The counts on the My books tabs (#85 10b): my current loans, my requests
// (open requests + reservations, as the Requests page lists them), and on Owned
// books what waits for me to answer (10h: friends asking + returns to confirm, the
// page's Requests and Returns counters added up; #149 adds extension requests). null = not known (still loading,
// or a call failed): the tab then shows no count. Pages that change them
// (withdrawing, reporting or confirming a return, answering a request) call refresh().
@Injectable({ providedIn: 'root' })
export class MyBooksCountsService {
  private borrowRequests = inject(BorrowRequestsService);
  private userActions = inject(UserActionsService);
  private myBooks = inject(MyBooksService);

  readonly loans = signal<number | null>(null);
  readonly requests = signal<number | null>(null);
  readonly toAnswer = signal<number | null>(null);

  refresh() {
    const quietly = <T,>(obs: Observable<T>) => obs.pipe(catchError(() => of(null)));
    forkJoin({
      loans: quietly(this.userActions.getBorrowedBooks()),
      requests: quietly(this.borrowRequests.getMine()),
      reservations: quietly(this.userActions.getReservedBooks()),
      incoming: quietly(this.borrowRequests.getIncoming()),
      ownBooks: quietly(this.myBooks.getAll()),
    })
      .pipe(
        map(({ loans, requests, reservations, incoming, ownBooks }) => {
          const r = countOf(requests);
          const q = countOf(reservations);
          const asking = countOf(incoming);
          // Returns to confirm and extension requests (#149): both wait for the owner on a loan
          const returns = ownBooks?.isSuccess
            ? ownBooks.result.filter(isReturnToConfirm).length + ownBooks.result.filter(isExtensionToAnswer).length
            : null;
          return {
            loans: countOf(loans),
            requests: r === null || q === null ? null : r + q,
            toAnswer: asking === null || returns === null ? null : asking + returns,
          };
        }),
      )
      .subscribe(({ loans, requests, toAnswer }) => {
        this.loans.set(loans);
        this.requests.set(requests);
        this.toAnswer.set(toAnswer);
      });
  }
}
