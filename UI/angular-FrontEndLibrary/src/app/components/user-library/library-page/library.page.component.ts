import {
  AfterViewInit,
  Component,
  DestroyRef,
  HostListener,
  ViewChild,
  ChangeDetectionStrategy,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { map } from 'rxjs';
import { NgTemplateOutlet } from '@angular/common';

import { LibraryBook, ILoggedInUser } from '../../../Models/interfaces';
import { LibraryService } from '../../../Services/library.services';
import { AuthService } from '../../../Services/auth.service';
import { LibraryUiService } from '../../../Services/library-ui.service';
import { ReadingListService } from '../../../Services/reading-list.service';
import { GenreDisplayNames, GenreEnums, realGenres } from '../../../Helpers/Enums/enum';
import { BookCoverListComponent } from '../../books/book-cover-list/book-cover-list.component';
import { BookPopupComponent } from '../../books/book-popup/book-popup.component';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { ScrollStripComponent } from '../../layout/scroll-strip/scroll-strip.component';
import { LibraryFilterPanelComponent, LibraryPanelFilters } from './filter-panel/library-filter-panel.component';
import {
  FORMAT_FILTERS,
  LIBRARY_FILTERS,
  LIBRARY_SORT_OPTIONS,
  LibrarySort,
  LibraryUrl,
  STATUS_FILTERS,
  libraryFriends,
  mostReviewed,
  newArrivals,
  readLibraryUrl,
  shownLibraryBooks,
} from '../../../Helpers/library';
import {
  GENRE_CARD_STYLES,
  GenreCardStyle,
} from '../../../Helpers/genre-styles/genre-cards';

@Component({
  selector: 'app-library',
  templateUrl: './library-page.component.html',
  styleUrls: ['./library-page.component.css'],
  standalone: true,
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [
    BookCoverListComponent,
    BookPopupComponent,
    ScrollStripComponent,
    LibraryFilterPanelComponent,
    FormsModule,
    NgTemplateOutlet,
    RouterLink,
  ],
})
export class LibraryComponent implements AfterViewInit {
  private destroyRef = inject(DestroyRef);
  user: ILoggedInUser | null = null;
  currentUserId: string = '';
  readonly books = signal<LibraryBook[]>([]); // Every book; the template shows visibleBooks
  readonly loading = signal(true);
  readonly loadError = signal(false);

  viewMode: 'grid' | 'list' = 'grid';
  genresExpanded = false;

  // The filter panel (app-library-filter-panel) edits a draft that only takes effect on "Apply filters"
  filtersOpen = false;

  readonly libraryFilters = LIBRARY_FILTERS;
  readonly statusFilters = STATUS_FILTERS;
  readonly formatFilters = FORMAT_FILTERS;
  readonly sortOptions = LIBRARY_SORT_OPTIONS;
  // One illustrated card per genre ("All" is the header link, not a card)
  genreCards = realGenres.map((g) => ({
    value: g,
    label: GenreDisplayNames[g],
    ...(GENRE_CARD_STYLES[g] ??
      ({ tint: '#ecdcc4', ink: '#6b4a2a', icon: 'bi-bookmark' } as GenreCardStyle)),
  }));
  readonly allGenres = GenreEnums.All;

  @ViewChild('genreStrip') genreStrip?: ScrollStripComponent;
  // The book popup (app-book-popup) is open while a book is selected
  selectedBook: LibraryBook | null = null;
  isSuperAdmin: boolean = false;
  constructor(
    private libraryService: LibraryService,
    private authService: AuthService,
    private libraryUi: LibraryUiService,
    private router: Router,
    private route: ActivatedRoute,
    private readingList: ReadingListService,
  ) {}

  // The filters live in the URL (see readLibraryUrl), so a reload, a link or coming back keeps
  // them; filtering and sorting happen client-side over the loaded books. Owner = one friend's
  // books (?owner=<user name>, as the Owner filter on Loans and Requests; the Friends page's
  // Browse link sets it). showAll = "See all" pressed: list every book even without filters.
  readonly query = toSignal(this.route.queryParamMap.pipe(map(readLibraryUrl)), {
    initialValue: readLibraryUrl(this.route.snapshot.queryParamMap),
  });

  ngOnInit(): void {
    // The panel starts closed; tell the topbar, and again when leaving the page
    this.libraryUi.filtersOpen.set(false);
    this.destroyRef.onDestroy(() => this.libraryUi.filtersOpen.set(false));
    this.libraryUi.filtersToggled$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => (this.filtersOpen ? this.closeFilters() : this.openFilters()));
    this.authService
      .getCurrentUser()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((user) => {
        this.user = user;
        this.currentUserId = user?.userId ?? '';
        this.isSuperAdmin = !!user?.isSuperAdmin; // <-- Set here, after user is loaded
      });
    this.route.queryParamMap
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((params) => {
        // The topbar's Filters button on other pages links here with
        // filters=open; open the panel and drop the flag from the URL
        if (params.get('filters') === 'open') {
          this.openFilters();
          this.router.navigate([], {
            relativeTo: this.route,
            queryParams: { filters: null },
            queryParamsHandling: 'merge',
            replaceUrl: true,
          });
        }
      });
    this.getAllBooks();
  }

  getAllBooks() {
    this.libraryService.getAllBooks().subscribe(
      (response: { isSuccess: boolean; result: LibraryBook[] }) => {
        this.books.set(response.isSuccess && Array.isArray(response.result) ? response.result : []);
        this.loading.set(false);
        this.loadError.set(false);
        // The "…ByMe" flags come from the server, so an open popup takes the fresh copy
        if (this.selectedBook) {
          const fresh = this.books().find((b) => b.bookId === this.selectedBook!.bookId);
          if (fresh) this.selectedBook = fresh;
        }
      },
      () => {
        this.books.set([]);
        this.loading.set(false);
        this.loadError.set(true);
      },
    );
  }

  readonly visibleBooks = computed(() => {
    const q = this.query();
    return shownLibraryBooks(this.books(), q, q.sort);
  });

  // ---------- Browse view: shelves of books ----------
  readonly newArrivalBooks = computed(() => newArrivals(this.books()));
  readonly popularBooks = computed(() => mostReviewed(this.books()));

  // Any search, filter or "see all" swaps the shelves for the full results list
  readonly isResultsMode = computed(() => this.query().showAll || this.activeFilters().length > 0);

  // The filters in effect, as removable chips above the results
  readonly activeFilters = computed(() => {
    const q = this.query();
    const chips: { label: string; clear: () => void }[] = [];
    if (q.q.trim()) {
      chips.push({ label: `"${q.q.trim()}"`, clear: () => this.setQuery({ q: '' }) });
    }
    if (q.genre !== GenreEnums.All) {
      chips.push({
        label: GenreDisplayNames[q.genre],
        clear: () => this.onGenreSelected(GenreEnums.All),
      });
    }
    if (q.format !== 'all') {
      chips.push({
        label: this.formatFilters.find((f) => f.value === q.format)!.label,
        clear: () => this.setQuery({ format: 'all' }),
      });
    }
    if (q.minimumRating) {
      chips.push({
        label: `${q.minimumRating}+ stars`,
        clear: () => this.setQuery({ minimumRating: 0 }),
      });
    }
    if (q.library !== 'all' && !q.owner) {
      chips.push({
        label: this.libraryFilters.find((f) => f.value === q.library)!.label,
        clear: () => this.setQuery({ library: 'all' }),
      });
    }
    if (q.owner) {
      chips.push({
        label: `${q.owner}'s books`,
        clear: () => this.setQuery({ owner: '', library: 'all' }),
      });
    }
    if (q.status !== 'all') {
      chips.push({
        label: this.statusFilters.find((f) => f.value === q.status)!.label,
        clear: () => this.setQuery({ status: 'all' }),
      });
    }
    return chips;
  });

  readonly resultsTitle = computed(() => {
    if (this.activeFilters().length === 0) return 'All books';
    return this.query().q.trim() ? 'Search results' : 'Filtered books';
  });

  // "See all" on a shelf lists every book in that shelf's order
  seeAll(sort: LibrarySort) {
    this.setQuery({ sort, showAll: true });
    window.scrollTo({ top: 0 });
  }

  setSort(sort: LibrarySort) {
    this.setQuery({ sort });
  }

  // ---------- Filter panel ----------
  /** The friends whose books are in the library (shared with me), A → Z, with their picture */
  readonly friendOptions = computed(() => libraryFriends(this.books()));

  // The panel is created on open, so it starts from the filters in effect
  openFilters() {
    this.filtersOpen = true;
    this.libraryUi.filtersOpen.set(true);
  }

  closeFilters() {
    this.filtersOpen = false;
    this.libraryUi.filtersOpen.set(false);
  }

  applyFilters(filters: LibraryPanelFilters) {
    this.setQuery(filters);
    this.closeFilters();
  }

  @HostListener('document:keydown.escape')
  onEscape() {
    if (this.filtersOpen) {
      this.closeFilters();
    }
  }

  /** Changes some filters by rewriting the URL; defaults are left out. replaceUrl: picking
   *  filters doesn't add history entries. */
  private setQuery(patch: Partial<LibraryUrl>) {
    const f = { ...this.query(), ...patch };
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: {
        genre: f.genre === GenreEnums.All ? null : GenreEnums[f.genre],
        q: f.q.trim() || null,
        view: f.showAll ? 'all' : null,
        library: f.library === 'all' ? null : f.library,
        owner: f.owner || null,
        format: f.format === 'all' ? null : f.format,
        rating: f.minimumRating || null,
        status: f.status === 'all' ? null : f.status,
        sort: f.sort === 'title' ? null : f.sort,
      },
      replaceUrl: true,
    });
  }

  // Back to the browse view with no filters at all
  clearFilters() {
    this.router.navigate([], { relativeTo: this.route, queryParams: {}, replaceUrl: true });
  }

  // The popup (app-book-popup) loads the rest and does the actions; it says "changed"
  // after a request or withdraw, and getAllBooks hands it the fresh copy
  onBookRowClicked(book: LibraryBook) {
    this.selectedBook = book;
  }

  // The ribbon on a cover; the reading list lives on the user, so the books needn't reload
  toggleReadList(book: LibraryBook) {
    this.readingList.toggle(book, this.user);
  }

  retry() {
    this.loading.set(true);
    this.loadError.set(false);
    this.getAllBooks();
  }
  closeBook() {
    this.selectedBook = null;
  }

  onGenreSelected(genre: GenreEnums) {
    this.setQuery({ genre });
  }

  // When arriving with ?genre=…, centre that genre in the strip
  ngAfterViewInit() {
    const genre = this.query().genre;
    if (genre !== GenreEnums.All) {
      this.genreStrip?.centerOn(`[data-genre="${genre}"]`);
    }
  }
}
