import { ChangeDetectionStrategy, Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { BehaviorSubject, Observable, combineLatest, of } from 'rxjs';
import { catchError, map, startWith, switchMap } from 'rxjs/operators';
import { FeedReview, ReviewFeed, ReviewFeedQuery } from '../../../Models/interfaces';
import { ReviewService } from '../../../Services/review.service';
import { BookPopupService } from '../../../Services/book-popup.service';
import { DEFAULT_PROFILE_PICTURE } from '../../../Helpers/profile-pictures';
import { GenreDisplayNames, GenreEnums, genreValues } from '../../../Helpers/Enums/enum';
import { REVIEW_FEED_SORT_OPTIONS, hasFeedFilters, readReviewFeedQuery } from '../../../Helpers/review-feed';
import { RATING_FILTER_OPTIONS } from '../../../Helpers/user-reviews';
import { FilterBarComponent, FilterDef, OutsideChip } from '../../layout/filter-bar/filter-bar.component';
import { PageTab, PageTabsComponent } from '../../layout/page-tabs/page-tabs.component';
import { UserLinkComponent } from '../../layout/user-link/user-link.component';
import { PagerComponent } from '../../layout/pager/pager.component';
import { ReviewCardComponent } from '../../books/review-card/review-card.component';
import { MenuDirective } from '../../layout/menu/menu.directive';
import { ReasonDialogComponent, ReasonDialogOptions } from '../../layout/reason-dialog/reason-dialog.component';
import { ToastService } from '../../../Services/toast.service';
import { REPORTED_TOAST, reportReviewOptions } from '../../../Helpers/review-reports';

/** Discover's pages as tabs on the card, as in the main menu; Recommendations is still to come */
const DISCOVER_TABS: PageTab[] = [
  { label: 'Recommendations', icon: 'bi-stars', soon: true },
  { label: 'Reviews', icon: 'bi-chat-left-text', route: '/discover/reviews' },
];

const PAGE_SIZE = 10; // even, so the two columns fill

type State =
  | { kind: 'loading' }
  | { kind: 'error' }
  | { kind: 'ready'; feed: ReviewFeed; readMatches: number }; // readMatches: see withReadCount

type EmptyKind = 'past-last-page' | 'no-books' | 'no-friends-reviews' | 'all-read' | 'no-match' | 'no-reviews';

/** Discover > Reviews (#194): other readers' reviews of books I can get, paged on the server. */
@Component({
  selector: 'app-discover-reviews-page',
  standalone: true,
  templateUrl: './discover-reviews-page.component.html',
  styleUrls: ['./discover-reviews-page.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink, PageTabsComponent, FilterBarComponent, ReviewCardComponent, UserLinkComponent, PagerComponent,
    MenuDirective, ReasonDialogComponent,
  ],
  host: { class: 'nn-compact' }, // the filter bar's search box as on the other list pages
})
export class DiscoverReviewsPageComponent {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private reviewService = inject(ReviewService);
  private bookPopup = inject(BookPopupService);
  private toast = inject(ToastService);

  /** #190: reviews I've reported since the page loaded ("Reported" at once), and the open dialog.
   *  The feed only has other people's reviews, so every card can be reported. */
  private readonly reportedNow = signal<ReadonlySet<number>>(new Set());
  readonly reporting = signal<{ reviewId: number; options: ReasonDialogOptions } | null>(null);

  readonly defaultPicture = DEFAULT_PROFILE_PICTURE;

  readonly tabs = DISCOVER_TABS;
  readonly sortOptions = REVIEW_FEED_SORT_OPTIONS;

  // The Filter card. The on/off ones are 'choices' with one option, like Rereads on My
  // reviews; every genre is listed, as on Manage books, since the server filters.
  readonly filterDefs: FilterDef[] = [
    { key: 'rating', label: 'Rating', allLabel: 'Any rating', kind: 'choices', options: RATING_FILTER_OPTIONS },
    {
      key: 'genre',
      label: 'Genre',
      allLabel: 'Any genre',
      options: genreValues
        .filter((g) => g !== GenreEnums.All)
        .map((g) => ({ value: String(g), label: GenreDisplayNames[g] })),
    },
    { key: 'from', label: 'From', allLabel: 'Everyone', kind: 'choices', options: [{ value: 'friends', label: 'From friends' }] },
    {
      key: 'includeRatingsOnly',
      label: 'Ratings without words',
      allLabel: 'Full reviews only',
      kind: 'choices',
      options: [{ value: 'true', label: 'Include ratings without words' }],
    },
    {
      key: 'includeRead',
      label: "Books I've read",
      allLabel: "Hide books I've read",
      kind: 'choices',
      options: [{ value: 'true', label: "Show books I've read" }],
    },
  ];

  private refresh$ = new BehaviorSubject<void>(undefined);

  /** The URL is the query (only what differs from the defaults): every change asks the API again,
   *  and so does Try again */
  readonly state = toSignal(
    combineLatest([this.route.queryParamMap, this.refresh$]).pipe(
      map(([p]): ReviewFeedQuery => ({ ...readReviewFeedQuery(p), pageSize: PAGE_SIZE })),
      switchMap((query) =>
        this.reviewService.getFeed(query).pipe(
          switchMap((res) => (res.isSuccess && res.result ? this.withReadCount(query, res.result) : of<State>({ kind: 'error' }))),
          catchError(() => of<State>({ kind: 'error' })),
          startWith<State>({ kind: 'loading' }),
        ),
      ),
    ),
    { initialValue: { kind: 'loading' } as State },
  );

  /** Nothing found while read books are hidden: are there matches among the books I've read?
   *  One more request for a single review with them shown; only its count is used. */
  private withReadCount(query: ReviewFeedQuery, feed: ReviewFeed): Observable<State> {
    const ready = (readMatches = 0): State => ({ kind: 'ready', feed, readMatches });
    if (feed.items.length > 0 || feed.totalCount > 0 || !feed.anyBooksToGet || query.from || query.includeRead) {
      return of(ready());
    }
    return this.reviewService.getFeed({ ...query, includeRead: true, page: undefined, pageSize: 1 }).pipe(
      map((res) => ready(res.isSuccess && res.result ? res.result.totalCount : 0)),
      catchError(() => of(ready())),
    );
  }

  /** Why the page is empty, checked in this order (see the template) */
  readonly empty = computed((): EmptyKind | null => {
    const s = this.state();
    if (s.kind !== 'ready' || s.feed.items.length > 0) return null;
    const q = this.query();
    if (s.feed.totalCount > 0) return 'past-last-page'; // a hand-typed ?page= beyond the end
    if (!s.feed.anyBooksToGet) return 'no-books';
    if (q.from) return 'no-friends-reviews';
    if (s.readMatches > 0) return 'all-read';
    return hasFeedFilters(q) ? 'no-match' : 'no-reviews';
  });

  retry() {
    this.refresh$.next();
  }

  /** "Show everyone", "Show books I've read" and "Go to page 1": one value changed, back to page 1 */
  setParam(key: string, value: string | null) {
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { [key]: value, page: null },
      queryParamsHandling: 'merge',
    });
  }

  /** Clear filters: the search and every filter, keeping the sort */
  clearFilters() {
    const keys = ['q', 'page', ...this.filterDefs.map((f) => f.key)];
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: Object.fromEntries(keys.map((k) => [k, null])),
      queryParamsHandling: 'merge',
    });
  }

  /** The URL as getFeed's query (only what differs from the defaults) */
  readonly query = toSignal(this.route.queryParamMap.pipe(map(readReviewFeedQuery)), { requireSync: true });

  // Read books are hidden by default, so a short feed doesn't look like missing reviews:
  // a dashed chip says so, and its x shows them (?includeRead=true).
  readonly outsideChips = computed((): OutsideChip[] =>
    this.query().includeRead
      ? []
      : [
          {
            key: 'includeRead',
            filter: "Books I've read",
            label: "Hiding books you've read",
            removeTo: 'true',
            removeLabel: "Show books you've read",
            icon: 'bi-eye-slash',
          },
        ],
  );

  /** The bar's "48 reviews": the server's count for the filters that are on */
  readonly feed = computed(() => {
    const s = this.state();
    return s.kind === 'ready' ? s.feed : null;
  });

  /** Open cards and the height their cell had while closed: the cell keeps it, so the row
   *  doesn't move, and the card reaches down over the next row. A new page starts closed. */
  readonly openHeights = linkedSignal<ReviewFeed | null, ReadonlyMap<number, number>>({
    source: this.feed,
    computation: () => new Map(),
  });

  toggled(reviewId: number, open: boolean, cell: HTMLElement) {
    const heights = new Map(this.openHeights());
    if (open) heights.set(reviewId, cell.offsetHeight);
    else heights.delete(reviewId);
    this.openHeights.set(heights);
  }

  /** Page 1 is the default, so it's left out of the URL (as on Manage books) */
  goToPage(page: number) {
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { page: page === 1 ? null : page },
      queryParamsHandling: 'merge',
    });
  }

  /** The head opens the book I can get, in its popup, with this review open and flashing */
  isReported(review: FeedReview): boolean {
    return review.reportedByMe || this.reportedNow().has(review.id);
  }

  report(review: FeedReview) {
    this.reporting.set({ reviewId: review.id, options: reportReviewOptions(this.reviewService, review.id, review.userName) });
  }

  onReportClosed(done: boolean) {
    const r = this.reporting();
    this.reporting.set(null);
    if (!done || !r) return;
    this.reportedNow.update((ids) => new Set(ids).add(r.reviewId));
    this.toast.success(REPORTED_TOAST);
  }

  open(review: FeedReview) {
    this.bookPopup.openById(review.bookId, review.id);
  }
}
