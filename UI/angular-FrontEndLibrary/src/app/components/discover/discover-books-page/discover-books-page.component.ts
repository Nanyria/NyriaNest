import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, ParamMap, Router } from '@angular/router';
import { fromEvent, map } from 'rxjs';
import { matchesText, readChoice, readNumber } from '../../../Helpers/list-query';
import { apiResult, loader, PanelKind } from '../../../Helpers/panel-state';
import { LibraryBook } from '../../../Models/interfaces';
import { AuthService } from '../../../Services/auth.service';
import { BookPopupService } from '../../../Services/book-popup.service';
import { LibraryService } from '../../../Services/library.services';
import { ReadingListService } from '../../../Services/reading-list.service';
import { BookShelfComponent } from '../../books/book-shelf/book-shelf.component';
import { FilterBarComponent } from '../../layout/filter-bar/filter-bar.component';
import { PagerComponent } from '../../layout/pager/pager.component';
import { ShelfComponent } from '../../layout/shelf/shelf.component';
import { ShelfToolsComponent } from '../../layout/shelf-tools/shelf-tools.component';
import { DiscoverBooks } from './discover-books';

/** The most books a page shows (#219) */
const CAP = 100;
/** Books on a page: three full shelves of 9 on a wide desktop */
const PAGE_SIZE = 27;

/** Search, sort and page from the URL; the filter bar and the pager write them */
function readQuery(p: ParamMap, page: DiscoverBooks) {
  return {
    q: p.get('q') ?? undefined,
    sort: readChoice(p, 'sort', page.sortOptions.map((o) => o.value), page.defaultSort),
    page: Math.max(1, Math.floor(readNumber(p, 'page') ?? 1) || 1),
  };
}

/** Books across a shelf at this window width: 9, 7 on small laptops, 5 on tablets, 3 on phones */
function booksPerShelf(width: number): number {
  if (width >= 1200) return 9;
  if (width >= 992) return 7;
  if (width >= 641) return 5;
  return 3;
}

// One of Discover's pages of books, under its title shelf: New arrivals (/discover/new-arrivals)
// or Reader favorites (/discover/favorites), as the route's data `books` says (discover-books.ts).
// Up to 100 books on shelves, a page of 27 at a time, with search and sort above them
// (app-filter-bar) and the pager under them. All of it is in the URL, so reload and Back keep it.
@Component({
  selector: 'app-discover-books-page',
  standalone: true,
  imports: [BookShelfComponent, FilterBarComponent, PagerComponent, ShelfComponent, ShelfToolsComponent],
  templateUrl: './discover-books-page.component.html',
  styleUrls: ['./discover-books-page.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DiscoverBooksPageComponent {
  private auth = inject(AuthService);
  private library = inject(LibraryService);
  private bookPopup = inject(BookPopupService);
  private readingListActions = inject(ReadingListService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);

  constructor() {
    // A change in the popup (a reading state, a request) shows here without a loading flash
    this.bookPopup.changed$.pipe(takeUntilDestroyed()).subscribe(() => this.libraryBooks.refresh());
  }

  readonly libraryBooks = loader(() => this.library.getAllBooks().pipe(map((r) => apiResult(r) ?? [])));
  readonly user = toSignal(this.auth.getCurrentUser(), { initialValue: null });
  /** Which page this is: a new route, not a new address, makes a new component */
  readonly page: DiscoverBooks = this.route.snapshot.data['books'];
  readonly sortOptions = this.page.sortOptions;
  readonly pageSize = PAGE_SIZE;

  readonly query = toSignal(this.route.queryParamMap.pipe(map((p) => readQuery(p, this.page))), {
    initialValue: readQuery(this.route.snapshot.queryParamMap, this.page),
  });

  private readonly width = toSignal(fromEvent(window, 'resize').pipe(map(() => window.innerWidth)), {
    initialValue: window.innerWidth,
  });
  readonly perShelf = computed(() => booksPerShelf(this.width()));

  /** The page's 100 books, in its default order */
  readonly picked = computed(() => {
    const s = this.libraryBooks.state();
    return s.kind === 'ready' ? this.page.pick(s.value, CAP) : [];
  });

  /** The ones the search leaves, in the chosen order */
  readonly shownBooks = computed(() => {
    const { q, sort } = this.query();
    return this.page.sort(this.picked().filter((b) => matchesText(q, b.title, b.author)), sort);
  });

  // The page from the URL, kept inside the list: a typed ?page=99 shows the last page
  readonly currentPage = computed(() => {
    const lastPage = Math.max(1, Math.ceil(this.shownBooks().length / PAGE_SIZE));
    return Math.min(this.query().page, lastPage);
  });
  readonly pageBooks = computed(() => {
    const start = (this.currentPage() - 1) * PAGE_SIZE;
    return this.shownBooks().slice(start, start + PAGE_SIZE);
  });

  /** The page's books, a shelf at a time */
  readonly shelves = computed(() => {
    const books = this.pageBooks(), per = this.perShelf(), rows: LibraryBook[][] = [];
    for (let i = 0; i < books.length; i += per) rows.push(books.slice(i, i + per));
    return rows;
  });

  /** Loading, an error, or nothing to show: on one shelf in the books' place */
  readonly state = computed((): PanelKind => {
    const s = this.libraryBooks.state();
    if (s.kind !== 'ready') return s.kind;
    return this.shownBooks().length ? 'ready' : 'empty';
  });
  readonly emptyText = computed(() =>
    this.picked().length ? this.page.noMatchText : this.page.noBooksText,
  );

  goToPage(page: number): void {
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { page: page === 1 ? null : page },
      queryParamsHandling: 'merge',
    });
  }

  openBook(book: LibraryBook): void {
    this.bookPopup.open(book);
  }

  toggleReadingList(book: LibraryBook): void {
    void this.readingListActions.toggle(book, this.user());
  }
}
