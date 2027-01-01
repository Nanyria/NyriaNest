import {
  ChangeDetectionStrategy,
  Component,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink, convertToParamMap } from '@angular/router';
import { BehaviorSubject, combineLatest, of } from 'rxjs';
import { catchError, map, switchMap } from 'rxjs/operators';
import { UserPageReview } from '../../../Models/interfaces';
import { AuthService } from '../../../Services/auth.service';
import { ReviewService } from '../../../Services/review.service';
import { BookPopupService } from '../../../Services/book-popup.service';
import { MyReviewActionsService } from '../../../Services/my-review-actions.service';
import { formatDay } from '../../../Helpers/loan-dates';
import {
  RATING_FILTER_OPTIONS,
  ReviewKind,
  USER_REVIEW_SORT_OPTIONS,
  WorkReviews,
  groupByWork,
  hasWords,
  readTimesLabel,
  readUserReviewsQuery,
  reviewCounts,
  shownWorkReviews,
} from '../../../Helpers/user-reviews';
import { FilterBarComponent, FilterDef, OutsideChip } from '../../layout/filter-bar/filter-bar.component';
import { PagerComponent } from '../../layout/pager/pager.component';
import { MenuDirective } from '../../layout/menu/menu.directive';
import { StarsComponent } from '../../books/stars/stars.component';
import { MyReviewEditorComponent } from '../../books/my-review-editor/my-review-editor.component';
import { ReasonDialogComponent, ReasonDialogOptions } from '../../layout/reason-dialog/reason-dialog.component';
import { ToastService } from '../../../Services/toast.service';
import { REPORTED_TOAST, reportReviewOptions } from '../../../Helpers/review-reports';
import { TipDirective } from '../../layout/tip/tip.directive';

type State =
  | { kind: 'loading' }
  | { kind: 'not-found' }
  | { kind: 'error' }
  | { kind: 'ready'; reviews: UserPageReview[] };

const PAGE_SIZE = 10;

const KIND_LABELS: Record<ReviewKind, string> = { full: 'Full reviews', stars: 'Ratings only' };

// A member's reviews at /users/:userName/reviews (#188): "See all" on their user page, and
// My reviews in the user menu and on the More page. Everyone's reviews are visible (#187).
// Laid out like My books: counters that filter (All, Full reviews, Ratings only) and the
// average, the shared filter bar, and a table with one row per book (work): its latest
// review. A full review opens with the chevron to its words, and a reread's earlier reviews
// fold under it; a ratings-only row of mine has "Add a few words" instead. On my own page
// ⋮ has Edit review (the popup's review editor, in the row), Open book and Delete review.
// On someone else's page a reader's ⋮ has Open book and Report review, and an earlier review
// has a flag (#190), for admins too.
@Component({
  selector: 'app-user-reviews-page',
  standalone: true,
  templateUrl: './user-reviews-page.component.html',
  styleUrls: ['./user-reviews-page.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TipDirective, RouterLink, FilterBarComponent, PagerComponent, MenuDirective, StarsComponent, MyReviewEditorComponent, ReasonDialogComponent],
  host: { class: 'nn-compact' }, // the filter bar's search box as on the other list pages
})
export class UserReviewsPageComponent {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private auth = inject(AuthService);
  private reviewService = inject(ReviewService);
  private bookPopup = inject(BookPopupService);
  private actions = inject(MyReviewActionsService);
  private injector = inject(Injector);
  private toast = inject(ToastService);
  // true = quietly: after a save the list stays in place while it reloads
  private refresh$ = new BehaviorSubject<boolean>(false);

  readonly sortOptions = USER_REVIEW_SORT_OPTIONS;
  readonly pageSize = PAGE_SIZE;
  readonly fallbackCover = 'assets/images/book-covers/BrownBook.svg';
  readonly formatDay = formatDay;
  readonly hasWords = hasWords;
  readonly readTimes = readTimesLabel;

  readonly userName = toSignal(this.route.paramMap.pipe(map((p) => p.get('userName') ?? '')), {
    initialValue: this.route.snapshot.paramMap.get('userName') ?? '',
  });
  private readonly user = toSignal(this.auth.getCurrentUser(), { initialValue: null });

  /** My own page: edit and delete, and "you" in the words */
  readonly isMe = computed(() => this.user()?.userName?.toLowerCase() === this.userName().toLowerCase());

  /** #190: a logged-in reader (admins too) on someone else's page may report their reviews */
  readonly canReport = computed(() => !!this.user() && !this.isMe());

  /** The Actions column: mine (edit, delete) or theirs to report */
  readonly hasActions = computed(() => this.isMe() || this.canReport());

  /** Reviews I've reported since the list loaded: "Reported" at once */
  private readonly reportedNow = signal<ReadonlySet<number>>(new Set());
  /** The report dialog, while it's open, and the review it's for */
  readonly reporting = signal<{ reviewId: number; options: ReasonDialogOptions } | null>(null);

  readonly state = signal<State>({ kind: 'loading' });

  /** One per book (work), in the order of each one's latest review */
  readonly works = computed((): WorkReviews[] => {
    const s = this.state();
    return s.kind === 'ready' ? groupByWork(s.reviews) : [];
  });

  readonly counts = computed(() => (this.state().kind === 'ready' ? reviewCounts(this.works()) : null));

  readonly query = toSignal(this.route.queryParamMap.pipe(map(readUserReviewsQuery)), {
    initialValue: readUserReviewsQuery(this.route.snapshot.queryParamMap),
  });

  readonly filterDefs: FilterDef[] = [
    { key: 'rating', label: 'Rating', allLabel: 'Any rating', kind: 'choices', options: RATING_FILTER_OPTIONS },
    { key: 'rereads', label: 'Rereads', allLabel: 'All books', kind: 'choices', options: [{ value: 'only', label: 'Rereads only' }] },
  ];

  // The counters' filter, outside the Filter card: a chip, so the list doesn't look short
  readonly outsideChips = computed((): OutsideChip[] => {
    const kind = this.query().kind;
    return kind ? [{ key: 'kind', filter: 'Show', label: KIND_LABELS[kind] }] : [];
  });

  readonly rows = computed(() => shownWorkReviews(this.works(), this.query()));

  // The page from the URL, kept inside the list: after deleting the last review on the last
  // page, or with a typed ?page=99, the last page shows instead
  readonly currentPage = computed(() => {
    const lastPage = Math.max(1, Math.ceil(this.rows().length / PAGE_SIZE));
    return Math.min(this.query().page, lastPage);
  });

  readonly pageRows = computed(() => {
    const start = (this.currentPage() - 1) * PAGE_SIZE;
    return this.rows().slice(start, start + PAGE_SIZE);
  });

  /** Open rows, by work, and open earlier reviews, by review id. Not in the URL; the
   *  filters and sorts leave them as they are. */
  readonly openWorks = signal<ReadonlySet<number>>(new Set());
  readonly openEarlier = signal<ReadonlySet<number>>(new Set());
  /** The review a link came for (?review=, from the user page): opened and marked */
  readonly focusedReviewId = signal<number | null>(null);
  private readonly reviewParam = toSignal(this.route.queryParamMap.pipe(map((p) => Number(p.get('review')) || null)), {
    initialValue: Number(this.route.snapshot.queryParamMap.get('review')) || null,
  });
  /** The review in its editor (⋮ Edit review, or "Add a few words") */
  readonly editing = signal<number | null>(null);

  constructor() {
    combineLatest([this.route.paramMap, this.refresh$])
      .pipe(
        switchMap(([params, quietly]) => {
          if (!quietly) this.state.set({ kind: 'loading' });
          return this.reviewService.getUserReviews(params.get('userName') ?? '').pipe(
            map((res): State =>
              res.isSuccess && Array.isArray(res.result) ? { kind: 'ready', reviews: res.result } : { kind: 'error' },
            ),
            catchError((err) => of<State>(err?.status === 404 ? { kind: 'not-found' } : { kind: 'error' })),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe((state) => this.state.set(state));
    // ?review= (#188: a slide on the user page whose book I can't open), once the reviews are in
    effect(() => {
      const id = this.reviewParam();
      if (id !== null && this.state().kind === 'ready') untracked(() => this.focusReview(id));
    });
    // A review saved in the popup (or a book changed there) shows here too
    this.bookPopup.changed$.pipe(takeUntilDestroyed()).subscribe(() => this.refresh$.next(true));
  }

  // ---------- The counters: each filters the list; again = all ----------
  showKind(kind: ReviewKind | null) {
    const on = kind !== null && this.query().kind === kind;
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { kind: on ? null : kind, page: null },
      queryParamsHandling: 'merge',
    });
  }

  // ---------- Opening rows ----------
  isOpen(group: WorkReviews): boolean {
    return this.openWorks().has(group.workId);
  }

  /** The chevron: when there are words or earlier reviews to show */
  canOpen(group: WorkReviews): boolean {
    return hasWords(group.latest) || group.earlier.length > 0;
  }

  toggle(group: WorkReviews) {
    this.openWorks.set(flip(this.openWorks(), group.workId));
  }

  isEarlierOpen(review: UserPageReview): boolean {
    return this.openEarlier().has(review.id);
  }

  toggleEarlier(review: UserPageReview) {
    this.openEarlier.set(flip(this.openEarlier(), review.id));
  }

  /** The second row shows while the row is open, or while its latest review is edited */
  showsDetails(group: WorkReviews): boolean {
    return this.isOpen(group) || this.editing() === group.latest.id;
  }

  /** Shows a review: the filters, sort and search cleared, its page, its row open (and the
   *  earlier review, if it is one), scrolled to and marked. ?review= then leaves the URL, so
   *  Back and a reload don't do it again. An unknown id only leaves the URL. */
  private focusReview(id: number) {
    const params: Record<string, string | number | null> = {
      review: null, q: null, sort: null, kind: null, rating: null, rereads: null, page: null,
    };
    const group = this.works().find((g) => g.latest.id === id || g.earlier.some((e) => e.id === id));
    if (group) {
      const all = shownWorkReviews(this.works(), readUserReviewsQuery(convertToParamMap({})));
      const page = Math.floor(all.findIndex((g) => g.workId === group.workId) / PAGE_SIZE) + 1;
      params['page'] = page === 1 ? null : page;
      if (this.canOpen(group)) this.openWorks.set(new Set([...this.openWorks(), group.workId]));
      if (group.latest.id !== id) this.openEarlier.set(new Set([...this.openEarlier(), id]));
      this.focusedReviewId.set(id);
    }
    this.router
      .navigate([], { relativeTo: this.route, queryParams: params, queryParamsHandling: 'merge', replaceUrl: true })
      .then(() => {
        if (!group) return;
        afterNextRender(
          () => document.querySelector(`[data-review-id="${id}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }),
          { injector: this.injector },
        );
      });
  }

  // ---------- Actions ----------
  openBook(review: UserPageReview) {
    if (review.bookId !== null) this.bookPopup.openById(review.bookId);
  }

  edit(review: UserPageReview) {
    this.editing.set(review.id);
  }

  async delete(review: UserPageReview) {
    if (await this.actions.delete(review, review.title)) this.saved();
  }

  isReported(review: UserPageReview): boolean {
    return review.reportedByMe || this.reportedNow().has(review.id);
  }

  report(review: UserPageReview) {
    this.reporting.set({ reviewId: review.id, options: reportReviewOptions(this.reviewService, review.id, this.userName()) });
  }

  onReportClosed(done: boolean) {
    const r = this.reporting();
    this.reporting.set(null);
    if (!done || !r) return;
    this.reportedNow.update((ids) => new Set(ids).add(r.reviewId));
    this.toast.success(REPORTED_TOAST);
  }

  /** After a save: the editor closes and the list reloads in place */
  saved() {
    this.editing.set(null);
    this.refresh$.next(true);
  }

  goToPage(page: number) {
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { page: page === 1 ? null : page },
      queryParamsHandling: 'merge',
    });
  }

  // "No books match": the search box follows the URL, so this clears it too
  clearFilters() {
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { q: null, kind: null, rating: null, rereads: null, page: null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  retry() {
    this.refresh$.next(false);
  }
}

function flip(set: ReadonlySet<number>, id: number): ReadonlySet<number> {
  const next = new Set(set);
  if (!next.delete(id)) next.add(id);
  return next;
}
