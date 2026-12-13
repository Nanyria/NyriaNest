import { Injectable, signal } from '@angular/core';
import { Subject } from 'rxjs';
import { LibraryBook } from '../Models/interfaces';

// The one book popup, opened from anywhere, like ConfirmService: the topbar search's dropdown,
// the Library and the Reading list set the book, and the shell's app-shell-book-popup shows it
// on whatever page you're on (#45).
@Injectable({ providedIn: 'root' })
export class BookPopupService {
  readonly book = signal<LibraryBook | null>(null);

  /** After a request or withdraw in the popup: pages with a list of books reload it */
  private readonly changedSource = new Subject<void>();
  readonly changed$ = this.changedSource.asObservable();

  open(book: LibraryBook): void {
    this.book.set(book);
  }

  close(): void {
    this.book.set(null);
  }

  notifyChanged(): void {
    this.changedSource.next();
  }
}
