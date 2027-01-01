import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { map } from 'rxjs';
import { highestRated, libraryLinkParams, newArrivals } from '../../../Helpers/library';
import { apiResult, loader, panelKind } from '../../../Helpers/panel-state';
import { LibraryBook } from '../../../Models/interfaces';
import { AuthService } from '../../../Services/auth.service';
import { BookPopupService } from '../../../Services/book-popup.service';
import { LibraryService } from '../../../Services/library.services';
import { ReadingListService } from '../../../Services/reading-list.service';
import { BookShelfComponent } from '../../books/book-shelf/book-shelf.component';
import { BookcaseComponent } from '../../layout/bookcase/bookcase.component';
import { ShelfTab, ShelfTabsComponent } from '../../layout/shelf-tabs/shelf-tabs.component';
import { TitleShelfComponent } from '../../layout/title-shelf/title-shelf.component';

// Discover's pages, as the arched tabs in its title shelf. New arrivals and Reader favorites get
// their pages later; until then they show, but aren't links.
const DISCOVER_TABS: ShelfTab[] = [
  { label: 'New arrivals', picture: '/assets/images/web-icons-1/icon-hourglass.png', route: '/discover/new-arrivals', soon: true },
  { label: 'Reader favorites', picture: '/assets/images/web-icons-1/star-4-point.png', route: '/discover/favorites', soon: true },
  { label: 'Reviews', picture: '/assets/images/web-icons-1/icon-quill.png', route: '/discover/reviews' },
];

// Discover (/discover): the first page in the wooden bookcase. Under the title shelf, the
// Library's newest books and its best rated, each on a shelf of its own (app-book-shelf).
@Component({
  selector: 'app-discover-page',
  standalone: true,
  imports: [BookcaseComponent, BookShelfComponent, ShelfTabsComponent, TitleShelfComponent],
  templateUrl: './discover-page.component.html',
  styleUrls: ['./discover-page.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DiscoverPageComponent {
  private auth = inject(AuthService);
  private library = inject(LibraryService);
  private bookPopup = inject(BookPopupService);
  private readingListActions = inject(ReadingListService);

  readonly tabs = DISCOVER_TABS;

  constructor() {
    // A change in the popup (a reading state, a request) shows here without a loading flash
    this.bookPopup.changed$.pipe(takeUntilDestroyed()).subscribe(() => this.libraryBooks.refresh());
  }

  /** The Library's books (shared ones, mine and my friends'), as on Home */
  readonly libraryBooks = loader(() => this.library.getAllBooks().pipe(map((r) => apiResult(r) ?? [])));
  /** The ribbons read my reading list from here; saving a book fetches me again */
  readonly user = toSignal(this.auth.getCurrentUser(), { initialValue: null });

  /** The twelve newest */
  readonly newBooks = computed(() => {
    const s = this.libraryBooks.state();
    return s.kind === 'ready' ? newArrivals(s.value) : [];
  });
  readonly newState = computed(() => panelKind(this.libraryBooks.state(), (books) => books.length === 0));
  readonly newestLink = libraryLinkParams({ sort: 'newest', showAll: true });

  /** The twelve best rated; a book no one has rated isn't a favorite yet */
  readonly favoriteBooks = computed(() => {
    const s = this.libraryBooks.state();
    return s.kind === 'ready' ? highestRated(s.value.filter((b) => b.ratingCount > 0)) : [];
  });
  readonly favoriteState = computed(() =>
    panelKind(this.libraryBooks.state(), (books) => !books.some((b) => b.ratingCount > 0)),
  );
  readonly topRatedLink = libraryLinkParams({ sort: 'rating', showAll: true });

  openBook(book: LibraryBook): void {
    this.bookPopup.open(book);
  }

  /** The ribbon on a book that can go on or off my reading list */
  toggleReadingList(book: LibraryBook): void {
    void this.readingListActions.toggle(book, this.user());
  }

  reload(): void {
    this.libraryBooks.reload();
  }
}
