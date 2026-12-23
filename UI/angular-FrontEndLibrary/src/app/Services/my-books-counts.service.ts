import { Injectable, inject, signal } from '@angular/core';
import { Observable, forkJoin, of } from 'rxjs';
import { catchError, map } from 'rxjs/operators';
import { BorrowRequestsService } from './borrow-requests.service';
import { UserActionsService } from './user-actions.service';
import { MyBooksService } from './my-books.service';
import { isExtensionToAnswer, isReturnToConfirm } from '../Helpers/owned-books';

const countOf = (res: { isSuccess?: boolean; result?: unknown[] } | null): number | null =>
  res?.isSuccess && Array.isArray(res.result) ? res.result.length : null;

// The counts on the My bookshelf tabs (#85 10b): my current loans; on Requests (#153) what
// friends ask me (to borrow a book, or for more time with one, #149) while there is any,
// else what I've asked for (open requests + reservations); on My books the returns to
// confirm. null = not known (still loading, or a call failed): the tab then shows no count.
// Pages that change them (withdrawing, reporting or confirming a return, answering a
// request) call refresh().
@Injectable({ providedIn: 'root' })
export class MyBooksCountsService {
  private borrowRequests = inject(BorrowRequestsService);
  private userActions = inject(UserActionsService);
  private myBooks = inject(MyBooksService);

  readonly loans = signal<number | null>(null);
  readonly requests = signal<number | null>(null);
  /** Requests counts what friends ask me (amber, waits for my answer), not what I asked */
  readonly requestsToAnswer = signal(false);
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
          const books = ownBooks?.isSuccess ? ownBooks.result : null;
          const received = asking === null || books === null ? null : asking + books.filter(isExtensionToAnswer).length;
          const sent = r === null || q === null ? null : r + q;
          return {
            loans: countOf(loans),
            requests: received ? received : sent,
            requestsToAnswer: !!received,
            toAnswer: books === null ? null : books.filter(isReturnToConfirm).length,
          };
        }),
      )
      .subscribe(({ loans, requests, requestsToAnswer, toAnswer }) => {
        this.loans.set(loans);
        this.requests.set(requests);
        this.requestsToAnswer.set(requestsToAnswer);
        this.toAnswer.set(toAnswer);
      });
  }
}
