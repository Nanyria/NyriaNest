import { Injectable, signal } from '@angular/core';
import { LibraryBook } from '../Models/interfaces';

// The book popup opened from anywhere, like ConfirmService: the topbar search's dropdown sets
// the book, and the shell's app-shell-book-popup shows it on whatever page you're on (#45).
// The Library and the Reading list keep their own popups, which reload their lists on changes.
@Injectable({ providedIn: 'root' })
export class BookPopupService {
  readonly book = signal<LibraryBook | null>(null);

  open(book: LibraryBook): void {
    this.book.set(book);
  }

  close(): void {
    this.book.set(null);
  }
}
