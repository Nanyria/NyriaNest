import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { NavigationStart, Router } from '@angular/router';
import { filter } from 'rxjs';
import { AuthService } from '../../../Services/auth.service';
import { BookPopupService } from '../../../Services/book-popup.service';
import { LibraryService } from '../../../Services/library.services';
import { BookPopupComponent } from '../../books/book-popup/book-popup.component';

/** The one book popup, in the app shell (#45): a book from the topbar search's dropdown, the
 *  Library or the Reading list opens here, in place. After a request or withdraw ("changed") it
 *  takes a fresh copy of the book, so the "…ByMe" flags are right, and tells the page to reload
 *  its list. Going to another page closes it. */
@Component({
  selector: 'app-shell-book-popup',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [BookPopupComponent],
  template: `
    <app-book-popup [book]="popup.book()" [focusReviewId]="popup.focusReviewId()" [user]="user()" (closed)="popup.close()" (changed)="refresh()" />
  `,
})
export class ShellBookPopupComponent {
  readonly popup = inject(BookPopupService);
  private readonly library = inject(LibraryService);
  readonly user = toSignal(inject(AuthService).getCurrentUser(), { initialValue: null });

  constructor() {
    inject(Router)
      .events.pipe(
        filter((e) => e instanceof NavigationStart),
        takeUntilDestroyed(),
      )
      .subscribe(() => this.popup.close());
  }

  refresh() {
    const open = this.popup.book();
    this.popup.notifyChanged();
    if (!open) return;
    this.library.getAllBooks().subscribe((response) => {
      const fresh = response.result?.find((b) => b.bookId === open.bookId);
      if (fresh && this.popup.book()?.bookId === open.bookId) this.popup.open(fresh);
    });
  }
}
