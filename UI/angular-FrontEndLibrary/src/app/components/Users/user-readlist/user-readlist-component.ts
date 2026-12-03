import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { BehaviorSubject, of } from 'rxjs';
import { catchError, map, startWith, switchMap } from 'rxjs/operators';
import { LibraryBook } from '../../../Models/interfaces';
import { AuthService } from '../../../Services/auth.service';
import { LibraryService } from '../../../Services/library.services';
import { ReadingListService } from '../../../Services/reading-list.service';
import { BookTypeDisplayNames, GenreDisplayNames } from '../../../Helpers/Enums/enum';
import { SORT_AUTHOR, SORT_NEWEST, SORT_OLDEST, SORT_TITLE } from '../../../Helpers/sort-options';
import {
  ReadingListBook,
  lendingOptions,
  ownerOptions,
  readReadingListQuery,
  readingListBooks,
  shownReadingList,
} from '../../../Helpers/reading-list';
import { FilterBarComponent, FilterDef, FilterOption } from '../../layout/filter-bar/filter-bar.component';
import { BookCoverListComponent } from '../../user-library/book-cover-list/book-cover-list.component';
import { BookPopupComponent } from '../../user-library/book-popup/book-popup.component';

type LibraryState =
  | { kind: 'loading' }
  | { kind: 'error' }
  | { kind: 'ready'; books: LibraryBook[] };

const SORT_OPTIONS: FilterOption[] = [SORT_NEWEST, SORT_OLDEST, SORT_TITLE, SORT_AUTHOR];

const byText = (a: string, b: string) => a.localeCompare(b, 'en', { sensitivity: 'base' });

// The Reading list (#85 10g, #67): the books I've bookmarked, as covers like the Library's,
// opening the same popup (Request, Withdraw, Download, the bookmark). The books come from
// the Library's list, so each has its owner, status and my requests; the bookmarks come
// with the logged-in user. Search, filters and sort are in the filter bar, kept in the URL.
// The cards are placeholders for reading state (#137: To read · Reading · Read).
@Component({
  selector: 'app-user-readlist',
  standalone: true,
  templateUrl: './user-readlist-component.html',
  styleUrls: ['./user-readlist-component.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [RouterLink, FilterBarComponent, BookCoverListComponent, BookPopupComponent],
  host: { class: 'nn-compact' }, // the filter bar's search box as on the other My books pages
})
export class UserReadlistComponent {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private auth = inject(AuthService);
  private library = inject(LibraryService);
  private readingList = inject(ReadingListService);
  private refresh$ = new BehaviorSubject<void>(undefined);

  readonly sortOptions = SORT_OPTIONS;

  readonly user = toSignal(this.auth.getCurrentUser(), { initialValue: null });

  // The Library's list; reloaded after a request or withdraw in the popup
  readonly state = toSignal(
    this.refresh$.pipe(
      switchMap(() =>
        this.library.getAllBooks().pipe(
          map((res): LibraryState =>
            res.isSuccess && Array.isArray(res.result) ? { kind: 'ready', books: res.result } : { kind: 'error' },
          ),
          catchError(() => of<LibraryState>({ kind: 'error' })),
          startWith<LibraryState>({ kind: 'loading' }),
        ),
      ),
    ),
    { initialValue: { kind: 'loading' } as LibraryState },
  );

  /** The bookmarked books I can see, newest bookmark first */
  readonly books = computed((): ReadingListBook[] => {
    const s = this.state();
    return s.kind === 'ready' ? readingListBooks(s.books, this.user()?.readList ?? []) : [];
  });

  readonly query = toSignal(this.route.queryParamMap.pipe(map(readReadingListQuery)), {
    initialValue: readReadingListQuery(this.route.snapshot.queryParamMap),
  });

  // Only what the list has, so a filter is never a list of empty choices
  readonly filterDefs = computed((): FilterDef[] => {
    const books = this.books();
    const present = <T,>(values: T[]) => [...new Set(values)];
    const genres = present(books.map((b) => b.genre)).sort((a, b) => byText(GenreDisplayNames[a], GenreDisplayNames[b]));
    const formats = present(books.map((b) => b.bookType)).sort((a, b) => a - b);
    return [
      { key: 'genre', label: 'Genre', allLabel: 'All genres', options: genres.map((g) => ({ value: String(g), label: GenreDisplayNames[g] })) },
      { key: 'bookType', label: 'Format', allLabel: 'All formats', options: formats.map((t) => ({ value: String(t), label: BookTypeDisplayNames[t] })) },
      { key: 'owner', label: 'Owner', allLabel: 'All owners', options: ownerOptions(books) },
      // Friends' physical books only: can I borrow it?
      { key: 'status', label: 'Status', allLabel: 'Any status', kind: 'choices', options: lendingOptions(books) },
    ];
  });

  readonly rows = computed(() => shownReadingList(this.books(), this.query()));

  /** The All card; null while loading or after an error ("–") */
  readonly count = computed(() => (this.state().kind === 'ready' ? this.books().length : null));

  // ---------- The popup ----------
  /** The open book's id; the popup gets the current copy, so a reload refreshes it */
  private readonly openId = signal<string | null>(null);
  readonly openBook = computed(() => {
    const id = this.openId();
    const s = this.state();
    return id && s.kind === 'ready' ? s.books.find((b) => b.bookId === id) ?? null : null;
  });

  open(book: LibraryBook) {
    this.openId.set(book.bookId);
  }

  close() {
    this.openId.set(null);
  }

  // A request or withdraw: the server works out myRequestId and isReservedByMe
  reload() {
    this.refresh$.next();
  }

  // The ribbon: off the list at once (a toast says so); the bookmarks live on the user
  toggle(book: LibraryBook) {
    this.readingList.toggle(book, this.user());
  }

  retry() {
    this.refresh$.next();
  }

  // "No books match": the search box follows the URL, so this clears it too
  clearFilters() {
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { q: null, genre: null, bookType: null, owner: null, status: null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }
}
