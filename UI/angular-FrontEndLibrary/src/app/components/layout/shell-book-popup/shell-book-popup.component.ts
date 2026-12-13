import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { AuthService } from '../../../Services/auth.service';
import { BookPopupService } from '../../../Services/book-popup.service';
import { LibraryService } from '../../../Services/library.services';
import { BookPopupComponent } from '../../books/book-popup/book-popup.component';

/** The book popup in the app shell (#45): a book picked in the topbar search's dropdown opens
 *  here, in place, on any page. After a request or withdraw ("changed") it takes a fresh copy
 *  of the book, as the Library page does, so the "…ByMe" flags are right. */
@Component({
  selector: 'app-shell-book-popup',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [BookPopupComponent],
  template: `
    <app-book-popup [book]="popup.book()" [user]="user()" (closed)="popup.close()" (changed)="refresh()" />
  `,
})
export class ShellBookPopupComponent {
  readonly popup = inject(BookPopupService);
  private readonly library = inject(LibraryService);
  readonly user = toSignal(inject(AuthService).getCurrentUser(), { initialValue: null });

  refresh() {
    const open = this.popup.book();
    if (!open) return;
    this.library.getAllBooks().subscribe((response) => {
      const fresh = response.result?.find((b) => b.bookId === open.bookId);
      if (fresh && this.popup.book()?.bookId === open.bookId) this.popup.open(fresh);
    });
  }
}
