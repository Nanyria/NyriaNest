import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { map } from 'rxjs';
import { highestRated, libraryLinkParams, newArrivals } from '../../../Helpers/library';
import { apiResult, loader, panelKind } from '../../../Helpers/panel-state';
import { FeedReview, LibraryBook } from '../../../Models/interfaces';
import { AuthService } from '../../../Services/auth.service';
import { BookPopupService } from '../../../Services/book-popup.service';
import { LibraryService } from '../../../Services/library.services';
import { ReadingListService } from '../../../Services/reading-list.service';
import { ReviewService } from '../../../Services/review.service';
import { BookShelfComponent } from '../../books/book-shelf/book-shelf.component';
import { ReviewCardComponent } from '../../books/review-card/review-card.component';
import { BookcaseComponent } from '../../layout/bookcase/bookcase.component';
import { ScrollStripComponent } from '../../layout/scroll-strip/scroll-strip.component';
import { ShelfComponent } from '../../layout/shelf/shelf.component';
import { ShelfTab, ShelfTabsComponent } from '../../layout/shelf-tabs/shelf-tabs.component';
import { TitleShelfComponent } from '../../layout/title-shelf/title-shelf.component';
import { UserLinkComponent } from '../../layout/user-link/user-link.component';

// Discover's pages, as the arched tabs in its title shelf. New arrivals and Reader favorites get
// their pages later; until then they show, but aren't links.
const DISCOVER_TABS: ShelfTab[] = [
  { label: 'New arrivals', picture: '/assets/images/web-icons-1/icon-hourglass.png', route: '/discover/new-arrivals', soon: true },
  { label: 'Reader favorites', picture: '/assets/images/web-icons-1/star-4-point.png', route: '/discover/favorites', soon: true },
  { label: 'Reviews', picture: '/assets/images/web-icons-1/icon-quill.png', route: '/discover/reviews' },
];

// Discover (/discover): the first page in the wooden bookcase. Under the title shelf, the
// Library's newest books and its best rated, each on a shelf of its own (app-book-shelf), and
// the three newest reviews on paper scrolls.
@Component({
  selector: 'app-discover-page',
  standalone: true,
  imports: [
    BookcaseComponent,
    BookShelfComponent,
    ReviewCardComponent,
    RouterLink,
    ScrollStripComponent,
    ShelfComponent,
    ShelfTabsComponent,
    TitleShelfComponent,
    UserLinkComponent,
  ],
  templateUrl: './discover-page.component.html',
  styleUrls: ['./discover-page.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DiscoverPageComponent {
  private auth = inject(AuthService);
  private library = inject(LibraryService);
  private bookPopup = inject(BookPopupService);
  private readingListActions = inject(ReadingListService);
  private reviews = inject(ReviewService);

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

  /** The three newest reviews, as on Home */
  readonly latestReviews = loader(() => this.reviews.getFeed({ sort: 'newest', pageSize: 3 }).pipe(map((r) => apiResult(r).items)));
  readonly reviewItems = computed(() => {
    const s = this.latestReviews.state();
    return s.kind === 'ready' ? s.value : [];
  });
  readonly reviewsState = computed(() => panelKind(this.latestReviews.state(), (items) => !items.length));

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

  /** A review opens in its book's popup, at the review (as on Home) */
  openReview(review: FeedReview): void {
    this.bookPopup.openById(review.bookId, review.id);
  }
}
