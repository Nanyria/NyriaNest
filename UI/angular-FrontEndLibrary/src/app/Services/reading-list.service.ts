import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ILoggedInUser, LibraryBook } from '../Models/interfaces';
import { AuthService } from './auth.service';
import { ToastService } from './toast.service';
import { UserActionsService } from './user-actions.service';

/** Is the book on the user's reading list? The list comes with the logged-in user. */
export function isOnReadingList(user: ILoggedInUser | null, bookId: number | string): boolean {
  return user?.readList?.some((item) => +item.bookId === +bookId) ?? false;
}

// Adding a book to the reading list or taking it off (stored as favorites), from the
// Library's covers and popup and from the Reading list page. Says how it went in a toast
// and refreshes the logged-in user, whose readList is what every page reads.
@Injectable({ providedIn: 'root' })
export class ReadingListService {
  private userActions = inject(UserActionsService);
  private auth = inject(AuthService);
  private toast = inject(ToastService);

  /** true if it changed. quiet: no toast when it works (the caller says it in its own); errors always show. */
  async toggle(
    book: Pick<LibraryBook, 'bookId' | 'title'>,
    user: ILoggedInUser | null,
    { quiet = false }: { quiet?: boolean } = {},
  ): Promise<boolean> {
    const onList = isOnReadingList(user, book.bookId);
    try {
      await firstValueFrom(
        onList ? this.userActions.removeFromFavorites(book.bookId) : this.userActions.addToFavorites(book.bookId),
      );
      if (!quiet) this.toast.success(
        onList
          ? `"${book.title}" was removed from your reading list.`
          : `"${book.title}" was added to your reading list.`,
        onList ? 'bookmark-dash' : 'bookmark-plus',
      );
      this.auth.refreshCurrentUser();
      return true;
    } catch (err: any) {
      const failure = onList
        ? `Couldn't remove "${book.title}" from your reading list.`
        : `Couldn't add "${book.title}" to your reading list.`;
      const reason: string | undefined = err?.error?.errorMessages?.[0];
      this.toast.error(reason ? `${failure} ${reason}` : failure);
      return false;
    }
  }
}
