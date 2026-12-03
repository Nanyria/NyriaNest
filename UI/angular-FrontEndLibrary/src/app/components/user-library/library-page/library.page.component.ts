import {
  AfterViewInit,
  Component,
  DestroyRef,
  HostListener,
  ViewChild,
  ChangeDetectionStrategy,
  inject,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NgTemplateOutlet } from '@angular/common';

import { LibraryBook, ILoggedInUser } from '../../../Models/interfaces';
import { LibraryService } from '../../../Services/library.services';
import { AuthService } from '../../../Services/auth.service';
import { LibraryUiService } from '../../../Services/library-ui.service';
import { ReadingListService } from '../../../Services/reading-list.service';
import { BookStatusEnum, BookTypeEnums, GenreEnums } from '../../../Helpers/Enums/enum';
import { BookCoverListComponent } from '../book-cover-list/book-cover-list.component';
import { BookPopupComponent } from '../book-popup/book-popup.component';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { SORT_AUTHOR, SORT_NEWEST, SORT_OLDEST, SORT_TITLE } from '../../../Helpers/sort-options';
import { ScrollStripComponent } from '../../layout/scroll-strip/scroll-strip.component';
import {
  BookTypeOptions,
  GenreOptions,
} from '../../../Helpers/Helper';
import {
  GENRE_CARD_STYLES,
  GenreCardStyle,
} from '../../../Helpers/genre-styles/genre-cards';

type StatusFilter = 'all' | 'available' | 'reserved' | 'checkedOut';
type LibraryFilter = 'all' | 'mine' | 'shared';
// Newest / oldest = added to the library (2026-12-03: the same words on every list);
// publication has its own sort, "Publication year" (the newest published first)
type SortOption = 'title' | 'author' | 'newest' | 'oldest' | 'year' | 'popular';
type BookFormatFilter = 'physical' | 'ebook' | 'audiobook' | 'all';

// Genre chips shown in the filter panel before "+ More" is pressed
const FILTER_GENRES_SHOWN = 6;

const byRecentlyAdded = (a: LibraryBook, b: LibraryBook) =>
  (Date.parse(b.dateAdded) || 0) - (Date.parse(a.dateAdded) || 0);
const byPublicationYear = (a: LibraryBook, b: LibraryBook) =>
  (Number(b.publicationYear) || 0) - (Number(a.publicationYear) || 0);
const byMostReviewed = (a: LibraryBook, b: LibraryBook) => b.reviewCount - a.reviewCount;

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
    FormsModule,
    NgTemplateOutlet,
    RouterLink,
  ],
})
export class LibraryComponent implements AfterViewInit {
  private destroyRef = inject(DestroyRef);
  user: ILoggedInUser | null = null;
  currentUserId: string = '';
  books: LibraryBook[] = []; // Every book; the template shows visibleBooks
  loading = true;
  loadError = false;

  // Filtering and sorting happen client-side over the loaded books
  searchTerm = '';
  selectedGenre: GenreEnums = GenreEnums.All;
  selectedStatus: StatusFilter = 'all';
  selectedLibrary: LibraryFilter = 'all';
  selectedBookFormat: BookFormatFilter = 'all';
  selectedMinimumRating = 0;
  sortBy: SortOption = 'title';
  viewMode: 'grid' | 'list' = 'grid';
  showAll = false; // "See all" pressed: list every book even without filters
  genresExpanded = false;

  // The filter panel edits a draft that only takes effect on "Apply filters"
  filtersOpen = false;
  allFilterGenresShown = false;
  draft = {
    genre: GenreEnums.All,
    status: 'all' as StatusFilter,
    library: 'all' as LibraryFilter,
    format: 'all' as BookFormatFilter,
    minimumRating: 0,
  };

  // Shared = not mine for now; friends' books get their own choice in #85
  libraryFilters: { value: LibraryFilter; label: string }[] = [
    { value: 'all', label: 'All libraries' },
    { value: 'mine', label: 'Mine' },
    { value: 'shared', label: 'Shared library' },
  ];
  statusFilters: { value: StatusFilter; label: string }[] = [
    { value: 'all', label: 'All' },
    { value: 'available', label: 'Available' },
    { value: 'reserved', label: 'Reserved' },
    { value: 'checkedOut', label: 'Checked out' },
  ];
  formatFilters: { value: BookFormatFilter; label: string }[] = [
    { value: 'physical', label: 'Physical book' },
    { value: 'ebook', label: 'E-book' },
    { value: 'audiobook', label: 'Audiobook' },
  ];
  ratingFilters = [0, 3, 4, 5];
  sortOptions: { value: SortOption; label: string }[] = [
    SORT_TITLE,
    SORT_AUTHOR,
    SORT_NEWEST,
    SORT_OLDEST,
    { value: 'year', label: 'Publication year' },
    { value: 'popular', label: 'Most reviewed' },
  ];
  // One illustrated card per genre ("All" is the header link, not a card)
  genreCards = Object.values(GenreEnums)
    .filter((g): g is GenreEnums => typeof g === 'number')
    .filter((g) => g !== GenreEnums.None && g !== GenreEnums.All)
    .map((g) => ({
      value: g,
      label: GenreOptions.displayNames[g],
      ...(GENRE_CARD_STYLES[g] ??
        ({ tint: '#ecdcc4', ink: '#6b4a2a', icon: 'bi-bookmark' } as GenreCardStyle)),
    }));
  readonly allGenres = GenreEnums.All;

  @ViewChild('genreStrip') genreStrip?: ScrollStripComponent;
  // The book popup (app-book-popup) is open while a book is selected
  selectedBook: LibraryBook | null = null;
  isSuperAdmin: boolean = false;
  bookTypeOptions = BookTypeOptions;
  genreOptions = GenreOptions;
  constructor(
    private libraryService: LibraryService,
    private authService: AuthService,
    private libraryUi: LibraryUiService,
    private router: Router,
    private route: ActivatedRoute,
    private readingList: ReadingListService,
  ) {}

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
    // Genre, search and "see all" live in the URL (/library?genre=Fantasy&q=dune)
    // so the topbar search and links can point straight at a filtered view
    this.route.queryParamMap
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((params) => {
        const genre = GenreEnums[params.get('genre') as keyof typeof GenreEnums];
        this.selectedGenre = genre ?? GenreEnums.All;
        this.searchTerm = params.get('q') ?? '';
        this.showAll = params.get('view') === 'all';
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
        this.books =
          response.isSuccess && Array.isArray(response.result)
            ? response.result
            : [];
        this.loading = false;
        this.loadError = false;
        // The "…ByMe" flags come from the server, so an open popup takes the fresh copy
        if (this.selectedBook) {
          const fresh = this.books.find((b) => b.bookId === this.selectedBook!.bookId);
          if (fresh) this.selectedBook = fresh;
        }
      },
      () => {
        this.books = [];
        this.loading = false;
        this.loadError = true;
      },
    );
  }

  get visibleBooks(): LibraryBook[] {
    const term = this.searchTerm.trim().toLowerCase();
    const filtered = this.books.filter(
      (book) =>
        (this.selectedGenre === GenreEnums.All ||
          book.genre === this.selectedGenre) &&
        this.matchesStatus(book) &&
        this.matchesLibrary(book) &&
        this.matchesFormat(book) &&
        this.matchesMinimumRating(book) &&
        (!term ||
          book.title?.toLowerCase().includes(term) ||
          book.author?.toLowerCase().includes(term) ||
          GenreOptions.displayNames[book.genre]?.toLowerCase().includes(term)),
    );
    return filtered.sort((a, b) => {
      switch (this.sortBy) {
        case 'author':
          return (a.author ?? '').localeCompare(b.author ?? '');
        case 'newest':
          return byRecentlyAdded(a, b);
        case 'oldest':
          return byRecentlyAdded(b, a);
        case 'year':
          return byPublicationYear(a, b);
        case 'popular':
          return byMostReviewed(a, b);
        default:
          return (a.title ?? '').localeCompare(b.title ?? '');
      }
    });
  }

  private matchesFormat(book: LibraryBook): boolean {
    switch (this.selectedBookFormat) {
      case 'physical':
        return (
          book.bookType === BookTypeEnums.Paperback ||
          book.bookType === BookTypeEnums.Hardcover
        );
      case 'ebook':
        return book.bookType === BookTypeEnums.EBook;
      case 'audiobook':
        return book.bookType === BookTypeEnums.Audiobook;
      default:
        return true;
    }
  }

  private matchesMinimumRating(book: LibraryBook): boolean {
    return (
      !this.selectedMinimumRating ||
      (book.averageRating ?? 0) >= this.selectedMinimumRating
    );
  }

  // ---------- Browse view: shelves of books ----------
  get newArrivalBooks(): LibraryBook[] {
    return [...this.books].sort(byRecentlyAdded).slice(0, 12);
  }

  get popularBooks(): LibraryBook[] {
    return [...this.books].sort(byMostReviewed).slice(0, 12);
  }

  // Any search, filter or "see all" swaps the shelves for the full results list
  get isResultsMode(): boolean {
    return this.showAll || this.activeFilters.length > 0;
  }

  // The filters in effect, as removable chips above the results
  get activeFilters(): { label: string; clear: () => void }[] {
    const chips: { label: string; clear: () => void }[] = [];
    if (this.searchTerm.trim()) {
      chips.push({
        label: `"${this.searchTerm.trim()}"`,
        clear: () => {
          this.searchTerm = '';
          this.updateQueryParams();
        },
      });
    }
    if (this.selectedGenre !== GenreEnums.All) {
      chips.push({
        label: GenreOptions.displayNames[this.selectedGenre],
        clear: () => this.onGenreSelected(GenreEnums.All),
      });
    }
    if (this.selectedBookFormat !== 'all') {
      chips.push({
        label: this.formatFilters.find((f) => f.value === this.selectedBookFormat)!.label,
        clear: () => (this.selectedBookFormat = 'all'),
      });
    }
    if (this.selectedMinimumRating) {
      chips.push({
        label: `${this.selectedMinimumRating}+ stars`,
        clear: () => (this.selectedMinimumRating = 0),
      });
    }
    if (this.selectedLibrary !== 'all') {
      chips.push({
        label: this.libraryFilters.find((f) => f.value === this.selectedLibrary)!.label,
        clear: () => (this.selectedLibrary = 'all'),
      });
    }
    if (this.selectedStatus !== 'all') {
      chips.push({
        label: this.statusFilters.find((f) => f.value === this.selectedStatus)!.label,
        clear: () => (this.selectedStatus = 'all'),
      });
    }
    return chips;
  }

  get resultsTitle(): string {
    if (this.activeFilters.length === 0) return 'All books';
    return this.searchTerm.trim() ? 'Search results' : 'Filtered books';
  }

  // "See all" on a shelf lists every book in that shelf's order
  seeAll(sort: SortOption) {
    this.sortBy = sort;
    this.showAll = true;
    this.updateQueryParams();
    window.scrollTo({ top: 0 });
  }

  // ---------- Filter panel ----------
  get filterGenreChips() {
    if (this.allFilterGenresShown) return this.genreCards;
    // Keep the chosen genre visible even when it's past the first few
    return this.genreCards.filter(
      (genre, index) =>
        index < FILTER_GENRES_SHOWN || genre.value === this.draft.genre,
    );
  }

  get hiddenFilterGenreCount(): number {
    return this.genreCards.length - this.filterGenreChips.length;
  }

  openFilters() {
    this.draft = {
      genre: this.selectedGenre,
      status: this.selectedStatus,
      library: this.selectedLibrary,
      format: this.selectedBookFormat,
      minimumRating: this.selectedMinimumRating,
    };
    this.filtersOpen = true;
    this.libraryUi.filtersOpen.set(true);
  }

  closeFilters() {
    this.filtersOpen = false;
    this.libraryUi.filtersOpen.set(false);
    this.allFilterGenresShown = false;
  }

  resetDraftFilters() {
    this.draft = {
      genre: GenreEnums.All,
      status: 'all',
      library: 'all',
      format: 'all',
      minimumRating: 0,
    };
  }

  applyFilters() {
    this.selectedGenre = this.draft.genre;
    this.selectedStatus = this.draft.status;
    this.selectedLibrary = this.draft.library;
    this.selectedBookFormat = this.draft.format;
    this.selectedMinimumRating = this.draft.minimumRating;
    this.updateQueryParams();
    this.closeFilters();
  }

  @HostListener('document:keydown.escape')
  onEscape() {
    if (this.filtersOpen) {
      this.closeFilters();
    }
  }

  private matchesLibrary(book: LibraryBook): boolean {
    switch (this.selectedLibrary) {
      case 'mine':
        return book.isMine;
      case 'shared':
        return !book.isMine;
      default:
        return true;
    }
  }

  private matchesStatus(book: LibraryBook): boolean {
    switch (this.selectedStatus) {
      case 'available':
        return (
          book.bookStatus === BookStatusEnum.Available ||
          book.bookStatus === BookStatusEnum.Returned
        );
      case 'reserved':
        return book.bookStatus === BookStatusEnum.Reserved;
      case 'checkedOut':
        return (
          book.bookStatus === BookStatusEnum.CheckedOut ||
          book.bookStatus === BookStatusEnum.Overdue
        );
      default:
        return true;
    }
  }

  // Keep genre and search in the URL without adding history entries per keystroke
  updateQueryParams() {
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: {
        genre:
          this.selectedGenre === GenreEnums.All
            ? null
            : GenreEnums[this.selectedGenre],
        q: this.searchTerm.trim() || null,
        view: this.showAll ? 'all' : null,
      },
      replaceUrl: true,
    });
  }

  // Back to the browse view with no filters at all
  clearFilters() {
    this.showAll = false;
    this.sortBy = 'title';
    this.searchTerm = '';
    this.selectedGenre = GenreEnums.All;
    this.selectedStatus = 'all';
    this.selectedLibrary = 'all';
    this.selectedBookFormat = 'all';
    this.selectedMinimumRating = 0;
    this.updateQueryParams();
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
    this.loading = true;
    this.loadError = false;
    this.getAllBooks();
  }
  closeBook() {
    this.selectedBook = null;
  }

  onGenreSelected(genre: GenreEnums) {
    this.selectedGenre = genre;
    this.updateQueryParams();
  }

  // When arriving with ?genre=…, centre that genre in the strip
  ngAfterViewInit() {
    if (this.selectedGenre !== GenreEnums.All) {
      this.genreStrip?.centerOn(`[data-genre="${this.selectedGenre}"]`);
    }
  }
}
