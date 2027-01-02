import { ChangeDetectionStrategy, Component, computed, DestroyRef, ElementRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, ParamMap, Router } from '@angular/router';
import { fromEvent, map } from 'rxjs';
import { GenreDisplayNames, GenreEnums, genreValues } from '../../../Helpers/Enums/enum';
import { FORMAT_FILTERS, LibraryFilters, matchesLibraryFilters, readLibraryUrl, STATUS_FILTERS } from '../../../Helpers/library';
import { matchesText, readChoice, readNumber } from '../../../Helpers/list-query';
import { READING_FILTERS, readingFilterLabel } from '../../../Helpers/reading-state';
import { apiResult, loader, PanelKind } from '../../../Helpers/panel-state';
import { LibraryBook } from '../../../Models/interfaces';
import { AuthService } from '../../../Services/auth.service';
import { BookPopupService } from '../../../Services/book-popup.service';
import { LibraryService } from '../../../Services/library.services';
import { ReadingListService } from '../../../Services/reading-list.service';
import { BookShelfComponent } from '../../books/book-shelf/book-shelf.component';
import { FilterBarComponent, FilterDef } from '../../layout/filter-bar/filter-bar.component';
import { PagerComponent } from '../../layout/pager/pager.component';
import { ShelfComponent } from '../../layout/shelf/shelf.component';
import { ShelfToolsComponent } from '../../layout/shelf-tools/shelf-tools.component';
import { DiscoverBooks } from './discover-books';

/** The most books a page shows (#219) */
const CAP = 100;
/** Books on a page: three full shelves of 9 on a wide desktop */
const PAGE_SIZE = 27;

/** Search, sort, filters and page from the URL; the filter bar and the pager write them. The
 *  filters are the Library's, in its words (?genre=Fantasy&format=ebook&status=available&
 *  reading=read): genre, format, availability and my reading; not whose books or rating, which
 *  these pages don't offer */
function readQuery(p: ParamMap, page: DiscoverBooks) {
  const url = readLibraryUrl(p);
  const filters: Omit<LibraryFilters, 'q'> = {
    genre: url.genre,
    format: url.format,
    status: url.status,
    reading: url.reading,
    library: 'all',
    owner: '',
    minimumRating: 0,
  };
  return {
    filters,
    q: p.get('q') ?? undefined,
    sort: readChoice(p, 'sort', page.sortOptions.map((o) => o.value), page.defaultSort),
    page: Math.max(1, Math.floor(readNumber(p, 'page') ?? 1) || 1),
  };
}

/** Books across a shelf: on phones 4, as the books are made smaller to fit (book-shelf.component.css);
 *  from 641px as many 90px books as fit in the shelf's width with 20px or more between them, 9 at
 *  the most. Each book takes 106px (90 and 8 on each side) and 4 more between and at the ends;
 *  the shelf keeps 16px at its sides on desktop and 10px on tablets (as book-shelf does). */
function booksPerShelf(windowWidth: number, pageWidth: number): number {
  if (windowWidth <= 640) return 4;
  const shelf = pageWidth - 2 * (windowWidth >= 992 ? 16 : 10);
  return Math.min(9, Math.max(1, Math.floor((shelf - 4) / 110)));
}

// One of Discover's pages of books, under its title shelf: New arrivals (/discover/new-arrivals)
// or Reader favorites (/discover/favorites), as the route's data `books` says (discover-books.ts).
// Up to 100 books on shelves, a page of 27 at a time, with search, sort and the Library's filters above them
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
    const host = inject(ElementRef).nativeElement as HTMLElement;
    const observer = new ResizeObserver(([entry]) => this.pageWidth.set(entry.contentRect.width));
    observer.observe(host);
    inject(DestroyRef).onDestroy(() => observer.disconnect());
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
  /** The page's own width, which the shelves fill */
  private readonly pageWidth = signal(window.innerWidth);
  readonly perShelf = computed(() => booksPerShelf(this.width(), this.pageWidth()));

  /** The page's 100 books, in its default order */
  readonly picked = computed(() => {
    const s = this.libraryBooks.state();
    return s.kind === 'ready' ? this.page.pick(s.value, CAP) : [];
  });

  /** The Filter card: the Library's filters and their words. Genre only offers the genres among
   *  the page's books, so none leads to an empty page; my reading only when logged in */
  readonly filterDefs = computed((): FilterDef[] => {
    const genres = new Set(this.picked().flatMap((b) => b.genres));
    const defs: FilterDef[] = [
      {
        key: 'genre',
        label: 'Genre',
        allLabel: 'Any genre',
        options: genreValues
          .filter((g) => g !== GenreEnums.All && genres.has(g))
          .map((g) => ({ value: GenreEnums[g], label: GenreDisplayNames[g] })),
      },
      { key: 'format', label: 'Format', allLabel: 'Any format', kind: 'choices', options: FORMAT_FILTERS },
      {
        key: 'status',
        label: 'Availability',
        allLabel: 'Any availability',
        kind: 'choices',
        options: STATUS_FILTERS.filter((f) => f.value !== 'all'),
      },
    ];
    if (this.user()) {
      defs.push({
        key: 'reading',
        label: 'Reading',
        allLabel: 'Any',
        kind: 'choices',
        options: READING_FILTERS.map((f) => ({ value: f, label: readingFilterLabel(f) })),
      });
    }
    return defs;
  });

  /** The ones the filters and the search leave, in the chosen order */
  readonly shownBooks = computed(() => {
    const { q, sort, filters } = this.query();
    const shown = this.picked().filter((b) => matchesLibraryFilters(b, filters, this.user()) && matchesText(q, b.title, b.author));
    return this.page.sort(shown, sort);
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
