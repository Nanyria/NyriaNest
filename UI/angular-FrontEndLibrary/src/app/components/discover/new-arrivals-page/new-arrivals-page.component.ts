import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, ParamMap, Router } from '@angular/router';
import { fromEvent, map } from 'rxjs';
import { newArrivals } from '../../../Helpers/library';
import { matchesText, readChoice, readNumber } from '../../../Helpers/list-query';
import { apiResult, loader, PanelKind } from '../../../Helpers/panel-state';
import { BOOK_SORTS, SORT_AUTHOR, SORT_NEWEST, SORT_OLDEST, SORT_TITLE, sortBooks } from '../../../Helpers/sort-options';
import { LibraryBook } from '../../../Models/interfaces';
import { AuthService } from '../../../Services/auth.service';
import { BookPopupService } from '../../../Services/book-popup.service';
import { LibraryService } from '../../../Services/library.services';
import { ReadingListService } from '../../../Services/reading-list.service';
import { BookShelfComponent } from '../../books/book-shelf/book-shelf.component';
import { FilterBarComponent, FilterOption } from '../../layout/filter-bar/filter-bar.component';
import { PagerComponent } from '../../layout/pager/pager.component';
import { ShelfComponent } from '../../layout/shelf/shelf.component';
import { ShelfToolsComponent } from '../../layout/shelf-tools/shelf-tools.component';

/** The newest books there are at most (#219) */
const CAP = 100;
/** Books on a page: three full shelves of 9 on a wide desktop */
const PAGE_SIZE = 27;
const SORT_OPTIONS: FilterOption[] = [SORT_NEWEST, SORT_OLDEST, SORT_TITLE, SORT_AUTHOR];

/** Search, sort and page from the URL; the filter bar and the pager write them */
function readQuery(p: ParamMap) {
  return {
    q: p.get('q') ?? undefined,
    sort: readChoice(p, 'sort', BOOK_SORTS, 'newest'),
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

// Discover > New arrivals (/discover/new-arrivals), under Discover's title shelf: the Library's
// 100 newest books on shelves, a page of 27 at a time, with search and sort above them
// (app-filter-bar) and the pager under them. All of it is in the URL, so reload and Back keep it.
@Component({
  selector: 'app-new-arrivals-page',
  standalone: true,
  imports: [BookShelfComponent, FilterBarComponent, PagerComponent, ShelfComponent, ShelfToolsComponent],
  templateUrl: './new-arrivals-page.component.html',
  styleUrls: ['./new-arrivals-page.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NewArrivalsPageComponent {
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
  readonly sortOptions = SORT_OPTIONS;
  readonly pageSize = PAGE_SIZE;

  readonly query = toSignal(this.route.queryParamMap.pipe(map(readQuery)), {
    initialValue: readQuery(this.route.snapshot.queryParamMap),
  });

  private readonly width = toSignal(fromEvent(window, 'resize').pipe(map(() => window.innerWidth)), {
    initialValue: window.innerWidth,
  });
  readonly perShelf = computed(() => booksPerShelf(this.width()));

  /** The 100 newest, newest first */
  readonly newest = computed(() => {
    const s = this.libraryBooks.state();
    return s.kind === 'ready' ? newArrivals(s.value, CAP) : [];
  });

  /** The ones the search leaves, in the chosen order */
  readonly shownBooks = computed(() => {
    const { q, sort } = this.query();
    return sortBooks(this.newest().filter((b) => matchesText(q, b.title, b.author)), sort);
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
    this.newest().length ? 'No new arrivals match your search.' : 'There are no books in the Library yet.',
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
