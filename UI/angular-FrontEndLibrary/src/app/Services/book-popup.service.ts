import { Injectable, inject, signal } from '@angular/core';
import { Subject } from 'rxjs';
import { LibraryBook } from '../Models/interfaces';
import { LibraryService } from './library.services';
import { ToastService } from './toast.service';

// The one book popup, opened from anywhere, like ConfirmService: the topbar search's dropdown,
// the Library and the Reading list set the book, and the shell's app-shell-book-popup shows it
// on whatever page you're on (#45). My books' pages open it by the book's ID (#187).
@Injectable({ providedIn: 'root' })
export class BookPopupService {
  private library = inject(LibraryService);
  private toast = inject(ToastService);

  readonly book = signal<LibraryBook | null>(null);
  /** A review to bring into view when the reviews load (#188: a review on the user page) */
  readonly focusReviewId = signal<number | null>(null);

  /** After a request or withdraw in the popup: pages with a list of books reload it */
  private readonly changedSource = new Subject<void>();
  readonly changed$ = this.changedSource.asObservable();

  open(book: LibraryBook, focusReviewId: number | null = null): void {
    this.focusReviewId.set(focusReviewId);
    this.book.set(book);
  }

  /** For pages whose rows aren't Library books (My owned books, Loans, Requests): finds the
   *  book in the Library list, as the shell does after a change, and opens it */
  openById(bookId: number | string, focusReviewId: number | null = null): void {
    this.library.getAllBooks().subscribe({
      next: (response) => {
        const book = response.result?.find((b) => +b.bookId === +bookId);
        if (book) this.open(book, focusReviewId);
        else this.toast.error("This book isn't in the Library any more.");
      },
      error: () => this.toast.error("The book couldn't be opened."),
    });
  }

  close(): void {
    this.book.set(null);
    this.focusReviewId.set(null);
  }

  notifyChanged(): void {
    this.changedSource.next();
  }
}
