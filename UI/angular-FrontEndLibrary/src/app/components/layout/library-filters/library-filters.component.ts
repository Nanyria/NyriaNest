import { ChangeDetectionStrategy, Component, DestroyRef, HostListener, computed, effect, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, NavigationStart, Router, convertToParamMap } from '@angular/router';
import { filter, map } from 'rxjs';
import { LibraryUrl, libraryFriends, libraryQueryParams, readLibraryUrl } from '../../../Helpers/library';
import { FriendsService } from '../../../Services/friends.service';
import { LibraryUiService } from '../../../Services/library-ui.service';
import {
  LibraryFilterPanelComponent,
  LibraryPanelFilters,
} from '../../user-library/library-page/filter-panel/library-filter-panel.component';

/** The Library's filter panel, rendered once in the app shell (#45), so the topbar's Filters
 *  button opens it in place on any page. On Library it starts from the filters in effect and
 *  "Apply filters" updates the results; elsewhere it starts from the defaults and the search
 *  text, and "Apply filters" goes to Library. Closing (✕, Esc, a click outside) stays put. */
@Component({
  selector: 'app-library-filters',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [LibraryFilterPanelComponent],
  template: `
    @if (libraryUi.filtersOpen()) {
      <app-library-filter-panel
        [filters]="start()"
        [friends]="friends()"
        [signedIn]="true"
        (applied)="apply($event)"
        (closed)="libraryUi.closeFilters()"
      />
    }
  `,
})
export class LibraryFiltersComponent {
  readonly libraryUi = inject(LibraryUiService);
  private readonly router = inject(Router);
  private readonly friendsService = inject(FriendsService);
  private readonly destroyRef = inject(DestroyRef);

  private readonly url = toSignal(
    this.router.events.pipe(
      filter((e) => e instanceof NavigationEnd),
      map(() => this.router.url),
    ),
    { initialValue: this.router.url },
  );

  private readonly onLibrary = computed(() => this.url().startsWith('/library'));

  /** The filters the panel starts from, and that "Apply filters" keeps (search, "See all", sort) */
  readonly start = computed<LibraryUrl>(() =>
    this.onLibrary()
      ? readLibraryUrl(this.router.parseUrl(this.url()).queryParamMap)
      : readLibraryUrl(convertToParamMap({ q: this.libraryUi.searchText() })),
  );

  /** Friends who share with me, fetched on each opening so a new friend shows up */
  readonly friends = signal<{ name: string; picture: string }[]>([]);

  constructor() {
    effect(() => {
      if (!this.libraryUi.filtersOpen()) return;
      this.friendsService
        .getOverview()
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: (res) => this.friends.set(libraryFriends(res.result?.friends ?? [])),
          error: () => this.friends.set([]), // the picker just shows no friends
        });
    });

    // Going to another page (a link, the bottom bar, Back) closes the panel
    this.router.events
      .pipe(
        filter((e) => e instanceof NavigationStart),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(() => this.libraryUi.closeFilters());
  }

  /** On Library the results update in place (no history entry); elsewhere it goes to Library */
  apply(filters: LibraryPanelFilters) {
    const queryParams = libraryQueryParams({ ...this.start(), ...filters });
    this.router.navigate(['/library'], { queryParams, replaceUrl: this.onLibrary() });
    this.libraryUi.closeFilters(); // also when nothing changed, so there's no navigation
  }

  @HostListener('document:keydown.escape')
  onEscape() {
    if (this.libraryUi.filtersOpen()) this.libraryUi.closeFilters();
  }
}
