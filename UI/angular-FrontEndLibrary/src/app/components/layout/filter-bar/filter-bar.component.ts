import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, HostListener, computed, effect, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, ParamMap, Router } from '@angular/router';
import { debounceTime, distinctUntilChanged, map } from 'rxjs/operators';
import { FilterCardComponent } from '../filter-card/filter-card.component';
import { FilterSectionComponent } from '../filter-card/filter-section.component';
import { ScrollStripComponent } from '../scroll-strip/scroll-strip.component';
import { NgTemplateOutlet } from '@angular/common';
import { InlayIconComponent } from '../inlay-icon/inlay-icon.component';
import { ShelfToolsComponent } from '../shelf-tools/shelf-tools.component';
import { TipDirective } from '../tip/tip.directive';

export interface FilterOption {
  value: string; // as it goes in the URL
  label: string;
}

/** One filter in the Filter card. Its value lives in the URL as ?{key}=… */
export interface FilterDef {
  key: string;
  label: string;          // "Genre": the card's heading for it; also names the chip for screen readers
  allLabel: string;       // the "no filter" choice, e.g. "Any status" (a radio button with 'choices')
  options: FilterOption[];
  /** 'chips' (default): click to filter, again to take it off, in one row that scrolls
   *  sideways, like Genre in the Library.
   *  'choices': radio buttons with allLabel first, like Availability in the Library. */
  kind?: 'chips' | 'choices';
}

/** A filter the page sets itself, outside the Filter card (e.g. My books' Requests
 *  counter): shown as a chip so the list doesn't look like missing books. ?{key}=… */
export interface OutsideChip {
  key: string;
  filter: string; // names the chip for screen readers
  label: string;
  /** A default the page states rather than a filter that is on (Discover > Reviews: "Hiding
   *  books you have read"): x sets ?{key}= to this instead of clearing it. Dashed, and not
   *  counted for Clear all. */
  removeTo?: string;
  /** What x does, for screen readers ("Show books you have read"); defaults to Remove filter */
  removeLabel?: string;
  /** A bootstrap icon before the label, e.g. bi-eye-slash */
  icon?: string;
}

let nextId = 0;

// The search and filters above a list (#85 10c), shared by the My books pages and
// Manage books. The page only reads the URL: My books filters its rows in the browser,
// Manage books sends the query to the API, which filters and pages.
// Sort (an icon with a menu) and search are always in view; the other filters open
// in a "Filter" card (app-filter-card, shared with the Library) under the Filters icon in
// the search field, with a count. Whatever is on shows as chips (× removes one) even
// while the card is closed, so a filtered list never looks like missing books.
// Everything lives in the URL (?q=, ?sort=, ?{key}=), so refresh and Back keep it;
// a change goes back to page 1 (?page=). Pages read the URL to filter their rows.
@Component({
  selector: 'app-filter-bar',
  standalone: true,
  templateUrl: './filter-bar.component.html',
  styleUrls: ['./filter-bar.component.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [ReactiveFormsModule, FilterCardComponent, FilterSectionComponent, ScrollStripComponent, InlayIconComponent, NgTemplateOutlet, TipDirective],
  host: { '[class.fb-host--panel]': 'wood' },
})
export class FilterBarComponent {
  private route = inject(ActivatedRoute);
  private router = inject(Router);

  readonly searchPlaceholder = input('Title or author…');
  readonly filters = input<FilterDef[]>([]);
  readonly sortOptions = input<FilterOption[]>([]);
  /** The sort used when ?sort= is missing; it's left out of the URL */
  readonly defaultSort = input<string>('');
  /** How many rows the filters leave: "3 of 12 books", and the card's "Show 3 books" */
  readonly resultCount = input<number | null>(null);
  /** How many rows there are without search or filters: the 12 in "3 of 12 books" */
  readonly totalCount = input<number | null>(null);
  /** What the rows are, singular and plural */
  readonly resultNoun = input<[string, string]>(['book', 'books']);
  /** Filters that are on but set outside the card (only the ones that are on) */
  readonly outsideChips = input<OutsideChip[]>([]);
  /** The wooden panel (app-shelf-tools) the bar is in, if it's in one */
  readonly shelf = inject(ShelfToolsComponent, { optional: true });
  /** In a wooden panel: light text, wooden buttons, the search on a scroll, its halves either
   *  side of the plaque, the chips in a row that scrolls sideways and the panel's switch */
  readonly wood = !!this.shelf;

  private readonly id = nextId++;
  readonly panelId = `filter-panel-${this.id}`;
  readonly sortMenuId = `sort-menu-${this.id}`;
  readonly open = signal(false);
  readonly sortOpen = signal(false);

  private readonly params = toSignal(this.route.queryParamMap, { initialValue: this.route.snapshot.queryParamMap });

  readonly search = new FormControl(this.route.snapshot.queryParamMap.get('q') ?? '', { nonNullable: true });

  readonly sort = computed(() => this.params().get('sort') ?? this.defaultSort());

  // What the sort button says to screen readers and on hover
  readonly sortLabel = computed(() => this.sortOptions().find((o) => o.value === this.sort())?.label ?? '');

  // The sort menu and the Filter card close on a click anywhere outside them
  // (the Filters icon toggles the card itself), and on Esc
  private host = inject(ElementRef<HTMLElement>);

  @HostListener('document:click', ['$event'])
  closeOnOutsideClick(event: MouseEvent) {
    const inside = (selector: string) => !!this.host.nativeElement.querySelector(selector)?.contains(event.target as Node);
    if (this.sortOpen() && !inside('.fb__sort')) this.sortOpen.set(false);
    if (this.open() && !inside('.fb__panel') && !inside('.fb__toggle')) this.open.set(false);
  }

  @HostListener('document:keydown.escape')
  closeOnEscape() {
    this.sortOpen.set(false);
    this.open.set(false);
  }

  // ---------- The Filter card ----------
  /** The fold-out sections that start open: decided when the card opens (the first
   *  filter, and any that's on), then left to the reader, so a click never folds one away */
  readonly openSections = signal<ReadonlySet<string>>(new Set());

  toggleCard() {
    if (!this.open()) {
      const first = this.filters()[0]?.key;
      this.openSections.set(new Set(this.filters().filter((f) => f.key === first || this.valueOf(f.key)).map((f) => f.key)));
    }
    this.open.set(!this.open());
  }

  /** What a section's header says is chosen: the choice, or "Any …" */
  choiceOf(f: FilterDef): string {
    const value = this.valueOf(f.key);
    return value ? (f.options.find((o) => o.value === value)?.label ?? value) : f.allLabel;
  }

  /** "12 books", or "3 of 12 books" while a search or filter is on */
  /** "12 books", or "3 of 12 books" while something is on: the numbers and the noun apart,
   *  so the wooden panel can show the numbers larger */
  readonly summary = computed(() => {
    const [one, many] = this.resultNoun();
    const total = this.totalCount();
    const shown = this.resultCount();
    if (total === null) return null;
    return { shown: this.hasAnything() ? shown : null, total, noun: total === 1 ? one : many };
  });

  readonly showLabel = computed(() => {
    const n = this.resultCount();
    if (n === null) return 'Show results';
    const [one, many] = this.resultNoun();
    return `Show ${n} ${n === 1 ? one : many}`;
  });

  /** The card's Reset: the filters, not the search or the sort */
  resetFilters() {
    this.set(Object.fromEntries(this.filters().map((f) => [f.key, null])));
  }

  // Every filter the page has, even with one choice (or none yet): a Filters button
  // that only shows up sometimes was confusing (#85 10c)
  readonly shownFilters = computed(() => this.filters());

  valueOf(key: string, p: ParamMap = this.params()): string {
    return p.get(key) ?? '';
  }

  // The filters that are on, as chips (search has its own box; sort only orders)
  readonly chips = computed(() => {
    const p = this.params();
    return this.filters()
      .filter((f) => p.has(f.key))
      .map((f) => ({
        key: f.key,
        filter: f.label,
        label: f.options.find((o) => o.value === p.get(f.key))?.label ?? p.get(f.key)!,
      }));
  });

  /** Every chip in the row: the page's own first, then the card's */
  readonly allChips = computed((): OutsideChip[] => [...this.outsideChips(), ...this.chips()]);

  readonly hasAnything = computed(
    () => this.allChips().some((c) => c.removeTo === undefined) || !!this.params().get('q'),
  );

  constructor() {
    this.shelf?.barInside.set(true);
    // Wait for a pause in typing before filtering
    this.search.valueChanges
      .pipe(debounceTime(300), map((q) => q.trim()), distinctUntilChanged(), takeUntilDestroyed(inject(DestroyRef)))
      .subscribe((q) => this.set({ q: q || null }));

    // Back/forward or a link can change ?q= without typing: keep the box in step
    effect(() => {
      const q = this.params().get('q') ?? '';
      if (this.search.value.trim() !== q) this.search.setValue(q, { emitEvent: false });
    });
  }

  /** null removes a param. replaceUrl: typing and picking don't fill the Back history. */
  set(patch: Record<string, string | null>) {
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { ...patch, page: null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  /** "" is the "All …" choice: the filter is removed */
  setFilter(key: string, value: string) {
    this.set({ [key]: value || null });
  }

  setSort(value: string) {
    this.set({ sort: value === this.defaultSort() ? null : value });
  }

  remove(key: string, to: string | null = null) {
    this.set({ [key]: to });
  }

  clearAll() {
    this.search.setValue('', { emitEvent: false });
    const keys = [...this.filters(), ...this.outsideChips()].map((f) => f.key);
    this.set({ q: null, ...Object.fromEntries(keys.map((k) => [k, null])) });
  }
}
