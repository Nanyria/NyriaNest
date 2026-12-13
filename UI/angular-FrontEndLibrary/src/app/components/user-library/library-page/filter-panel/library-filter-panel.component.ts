import { AfterViewInit, ChangeDetectionStrategy, Component, OnInit, ViewChild, input, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { GenreDisplayNames, GenreEnums, realGenres } from '../../../../Helpers/Enums/enum';
import {
  BookFormatFilter,
  FORMAT_FILTERS,
  LIBRARY_FILTERS,
  LibraryFilter,
  LibraryReadingFilter,
  LibraryUrl,
  RATING_FILTERS,
  STATUS_FILTERS,
  StatusFilter,
} from '../../../../Helpers/library';
import { READING_FILTERS, readingFilterLabel } from '../../../../Helpers/reading-state';
import { FilterCardComponent } from '../../../layout/filter-card/filter-card.component';
import { FilterSectionComponent } from '../../../layout/filter-card/filter-section.component';
import { ScrollStripComponent } from '../../../layout/scroll-strip/scroll-strip.component';

/** The filters the panel sets; search, "See all" and the sort stay on the page */
export type LibraryPanelFilters = Pick<LibraryUrl, 'genre' | 'status' | 'library' | 'owner' | 'format' | 'minimumRating' | 'reading'>;

/** The Library's "Filter" card (#162): edits a draft of the page's filters that only takes
 *  effect on "Apply filters". The shell's app-library-filters (#45) creates it on open and
 *  drops it on close, so each opening starts from the filters it's handed. */
@Component({
  selector: 'app-library-filter-panel',
  templateUrl: './library-filter-panel.component.html',
  styleUrls: ['./library-filter-panel.component.css'],
  standalone: true,
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [FilterCardComponent, FilterSectionComponent, ScrollStripComponent, FormsModule],
})
export class LibraryFilterPanelComponent implements OnInit, AfterViewInit {
  /** The filters in effect when the panel opened */
  readonly filters = input.required<LibraryPanelFilters>();
  /** The friends who share with me, for "Friends' books" */
  readonly friends = input.required<{ name: string; picture: string }[]>();
  /** Visitors only see the shared library, so they get no Library section */
  readonly signedIn = input.required<boolean>();

  readonly applied = output<LibraryPanelFilters>();
  readonly closed = output<void>();

  readonly libraryFilters = LIBRARY_FILTERS;
  readonly statusFilters = STATUS_FILTERS;
  readonly formatFilters = FORMAT_FILTERS;
  readonly ratingFilters = RATING_FILTERS;
  readonly readingFilters = READING_FILTERS.map((value) => ({ value, label: readingFilterLabel(value) }));
  readonly genres = realGenres.map((g) => ({ value: g, label: GenreDisplayNames[g] }));
  readonly allGenres = GenreEnums.All;

  @ViewChild('filterGenreStrip') filterGenreStrip?: ScrollStripComponent;

  draft = {
    genre: GenreEnums.All,
    status: 'all' as StatusFilter,
    library: 'all' as LibraryFilter,
    format: 'all' as BookFormatFilter,
    minimumRating: 0,
    reading: 'all' as LibraryReadingFilter,
    owner: '', // one friend, under "Friends' books"
  };
  // Which fold-out sections start open: decided when the panel opens (Genre, and any
  // with a choice set), then left to the reader, so a click never folds one away
  openSections = { genre: true, format: false, rating: false, library: false, status: false, reading: false };

  ngOnInit() {
    // Only the panel's own filters: the page may be handed more (search, sort)
    const { genre, status, library, owner, format, minimumRating, reading } = this.filters();
    this.draft = { genre, status, library, owner, format, minimumRating, reading };
    this.openSections = {
      genre: true,
      format: this.draft.format !== 'all',
      rating: this.draft.minimumRating !== 0,
      library: this.draft.library !== 'all',
      status: this.draft.status !== 'all',
      reading: this.draft.reading !== 'all',
    };
  }

  // The genre row scrolls sideways: once the panel is drawn, bring the chosen genre into view
  ngAfterViewInit() {
    if (this.draft.genre !== GenreEnums.All) {
      setTimeout(() => this.filterGenreStrip?.centerOn(`[data-genre="${this.draft.genre}"]`));
    }
  }

  // What a closed section says is chosen
  get genreSummary(): string {
    return this.draft.genre === GenreEnums.All ? 'Any genre' : GenreDisplayNames[this.draft.genre];
  }
  get formatSummary(): string {
    return this.formatFilters.find((f) => f.value === this.draft.format)?.label ?? 'Any format';
  }
  get ratingSummary(): string {
    return this.ratingLabel(this.draft.minimumRating);
  }
  get librarySummary(): string {
    const library = this.libraryFilters.find((f) => f.value === this.draft.library)!.label;
    return this.draft.owner ? `${library} · ${this.draft.owner}` : library;
  }
  get statusSummary(): string {
    return this.draft.status === 'all'
      ? 'Any availability'
      : this.statusFilters.find((f) => f.value === this.draft.status)!.label;
  }

  get readingSummary(): string {
    return this.draft.reading === 'all' ? 'Any' : readingFilterLabel(this.draft.reading);
  }

  ratingLabel(rating: number): string {
    return rating === 0 ? 'Any rating' : rating === 5 ? '5 stars' : `${rating}+ stars`;
  }

  setDraftLibrary(library: LibraryFilter) {
    this.draft.library = library;
    if (library !== 'friends') this.draft.owner = '';
  }

  // Click a friend to see only their books, again to see all friends' books
  toggleDraftOwner(name: string) {
    this.draft.owner = this.draft.owner === name ? '' : name;
  }

  resetDraft() {
    this.draft = {
      genre: GenreEnums.All,
      status: 'all',
      library: 'all',
      format: 'all',
      minimumRating: 0,
      reading: 'all',
      owner: '',
    };
  }

  apply() {
    // One friend's books only under Friends' books
    this.applied.emit({ ...this.draft, owner: this.draft.library === 'friends' ? this.draft.owner : '' });
  }
}
