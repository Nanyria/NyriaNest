import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { BehaviorSubject, forkJoin, of } from 'rxjs';
import { catchError, map, startWith, switchMap } from 'rxjs/operators';
import { FavoriteItem, LibraryBook } from '../../../Models/interfaces';
import { AuthService } from '../../../Services/auth.service';
import { LibraryService } from '../../../Services/library.services';
import { ReadingListService } from '../../../Services/reading-list.service';
import { UserActionsService } from '../../../Services/user-actions.service';
import { BookTypeDisplayNames, GenreDisplayNames } from '../../../Helpers/Enums/enum';
import { byText } from '../../../Helpers/sort-options';
import {
  READING_LIST_SORT_OPTIONS,
  ReadingListBook,
  defaultReadingListSort,
  lendingOptions,
  ownerOptions,
  readReadingListQuery,
  readingCounts,
  readingListBooks,
  shownReadingList,
} from '../../../Helpers/reading-list';
import { FilterBarComponent, FilterDef, FilterOption } from '../../layout/filter-bar/filter-bar.component';
import { BookCoverListComponent } from '../../books/book-cover-list/book-cover-list.component';
import { BookPopupService } from '../../../Services/book-popup.service';
import { ScrollStripComponent } from '../../layout/scroll-strip/scroll-strip.component';
import { READING_FILTERS, ReadingFilter, readingFilterLabel } from '../../../Helpers/reading-state';

/** Each reading card's emblem on the reading list picture: its symbol and its colour (theme nn-stat__emblem--…) */
const READING_EMBLEMS: Record<ReadingFilter, { icon: string; tone: string }> = {
  'to-read': { icon: 'bi-bookmark-fill', tone: 'to-read' },
  reading: { icon: 'bi-hourglass-split', tone: 'reading' },
  read: { icon: 'bi-check-lg', tone: 'read' },
};

type LibraryState =
  | { kind: 'loading' }
  | { kind: 'error' }
  | { kind: 'ready'; books: LibraryBook[]; readList: FavoriteItem[] };


// The Reading list (#85 10g, #67): the books I've bookmarked, as covers like the Library's,
// opening the same popup (Request, Withdraw, Download, the bookmark). The books come from
// the Library's list, so each has its owner, status and my requests; the bookmarks come
// with the logged-in user. Search, filters and sort are in the filter bar, kept in the URL.
// The cards count the list by my reading state (#67: To read · Reading · Read) and filter it.
@Component({
  selector: 'app-user-readlist',
  standalone: true,
  templateUrl: './user-readlist-component.html',
  styleUrls: ['./user-readlist-component.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [RouterLink, FilterBarComponent, BookCoverListComponent, ScrollStripComponent],
  host: { class: 'nn-compact' }, // the filter bar's search box as on the other My books pages
})
export class UserReadlistComponent {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private auth = inject(AuthService);
  private library = inject(LibraryService);
  private readingList = inject(ReadingListService);
  private userActions = inject(UserActionsService);
  private bookPopup = inject(BookPopupService);
  private refresh$ = new BehaviorSubject<void>(undefined);
  /** Taken off with the ribbon since the last load: hidden without loading the list again */
  private readonly removed = signal<ReadonlySet<number>>(new Set());

  readonly sortOptions: FilterOption[] = READING_LIST_SORT_OPTIONS;

  // The framed cards (#214): the reading list picture with the state's emblem on it, a
  // bookmark, an hourglass or a check
  readonly readingCards = READING_FILTERS.map((value) => ({ value, label: readingFilterLabel(value), emblem: READING_EMBLEMS[value] }));

  readonly user = toSignal(this.auth.getCurrentUser(), { initialValue: null });

  // The Library's list (covers, owners, lending) and my reading list (which books, when bookmarked,
  // when last read: #64), both loaded on each visit, so a book I started elsewhere is here too.
  // Reloaded after a request or withdraw in the popup.
  readonly state = toSignal(
    this.refresh$.pipe(
      switchMap(() => {
        this.removed.set(new Set());
        return forkJoin({ library: this.library.getAllBooks(), list: this.userActions.getUserFavorites() }).pipe(
          map(({ library, list }): LibraryState =>
            library.isSuccess && Array.isArray(library.result) && list.isSuccess && Array.isArray(list.result)
              ? { kind: 'ready', books: library.result, readList: list.result }
              : { kind: 'error' },
          ),
          catchError(() => of<LibraryState>({ kind: 'error' })),
          startWith<LibraryState>({ kind: 'loading' }),
        );
      }),
    ),
    { initialValue: { kind: 'loading' } as LibraryState },
  );

  /** The bookmarked books I can see, newest bookmark first */
  readonly books = computed((): ReadingListBook[] => {
    const s = this.state();
    if (s.kind !== 'ready') return [];
    const removed = this.removed();
    return readingListBooks(s.books, s.readList.filter((f) => !removed.has(+f.bookId)));
  });

  readonly query = toSignal(this.route.queryParamMap.pipe(map(readReadingListQuery)), {
    initialValue: readReadingListQuery(this.route.snapshot.queryParamMap),
  });
  /** Recently read under the "Reading" card (#64), else newest bookmark: left out of the URL */
  readonly defaultSort = computed(() => defaultReadingListSort(this.query().reading));

  // Only what the list has, so a filter is never a list of empty choices
  readonly filterDefs = computed((): FilterDef[] => {
    const books = this.books();
    const present = <T,>(values: T[]) => [...new Set(values)];
    const genres = present(books.flatMap((b) => b.genres)).sort((a, b) => byText(GenreDisplayNames[a], GenreDisplayNames[b]));
    const formats = present(books.map((b) => b.bookType)).sort((a, b) => a - b);
    return [
      { key: 'genre', label: 'Genre', allLabel: 'Any genre', options: genres.map((g) => ({ value: String(g), label: GenreDisplayNames[g] })) },
      { key: 'bookType', label: 'Format', allLabel: 'Any format', options: formats.map((t) => ({ value: String(t), label: BookTypeDisplayNames[t] })) },
      { key: 'owner', label: 'Owner', allLabel: 'Any owner', options: ownerOptions(books) },
      // Friends' physical books only: can I borrow it?
      { key: 'status', label: 'Status', allLabel: 'Any status', kind: 'choices', options: lendingOptions(books) },
    ];
  });

  readonly rows = computed(() => shownReadingList(this.books(), this.query()));

  /** The All card; null while loading or after an error ("–") */
  readonly count = computed(() => (this.state().kind === 'ready' ? this.books().length : null));

  /** To read, Reading and Read: of the whole list, not of the search or filters; null as count */
  readonly counts = computed(() => (this.state().kind === 'ready' ? readingCounts(this.books()) : null));

  // ---------- The cards: each filters the list, one at a time; again = all ----------
  showReading(reading: ReadingFilter | null) {
    const on = reading !== null && this.query().reading === reading;
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { reading: on ? null : reading },
      queryParamsHandling: 'merge',
    });
  }

  /** A card at 0 is on (not just nothing matching the search): say so plainly */
  emptyCardView(): string | null {
    const reading = this.query().reading;
    if (!reading || this.counts()?.[reading] !== 0) return null;
    return {
      'to-read': 'Every book on your list is Reading or Read.',
      reading: "You're not reading any of the books on your list.",
      read: "You haven't read any of the books on your list yet.",
    }[reading];
  }

  // ---------- The popup ----------
  // The shell's book popup; a request or withdraw there reloads the list, as the server
  // works out myRequestId and isReservedByMe
  constructor() {
    this.bookPopup.changed$.pipe(takeUntilDestroyed()).subscribe(() => this.refresh$.next());
  }

  open(book: LibraryBook) {
    this.bookPopup.open(book);
  }

  // The ribbon: every book here is on the list, so it takes it off, at once (a toast says so).
  // A book I'm reading or have read stays: the API refuses and the toast says why (#64).
  async toggle(book: LibraryBook) {
    if (await this.readingList.toggle(book, this.user())) this.removed.update((s) => new Set(s).add(+book.bookId));
  }

  retry() {
    this.refresh$.next();
  }

  // "No books match": the search box follows the URL, so this clears it too
  clearFilters() {
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { q: null, genre: null, bookType: null, owner: null, status: null, reading: null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }
}
