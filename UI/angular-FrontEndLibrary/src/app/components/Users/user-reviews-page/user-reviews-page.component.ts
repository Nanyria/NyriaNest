import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { NgTemplateOutlet } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { BehaviorSubject, combineLatest, of } from 'rxjs';
import { catchError, map, startWith, switchMap } from 'rxjs/operators';
import { UserPageReview } from '../../../Models/interfaces';
import { AuthService } from '../../../Services/auth.service';
import { ReviewService } from '../../../Services/review.service';
import { BookPopupService } from '../../../Services/book-popup.service';
import { MyReviewActionsService } from '../../../Services/my-review-actions.service';
import {
  USER_REVIEW_SORT_OPTIONS,
  WorkReviews,
  groupByWork,
  readTimesLabel,
  readUserReviewsQuery,
  shownWorkReviews,
} from '../../../Helpers/user-reviews';
import { FilterBarComponent } from '../../layout/filter-bar/filter-bar.component';
import { PagerComponent } from '../../layout/pager/pager.component';
import { MenuDirective } from '../../layout/menu/menu.directive';
import { ReviewCardComponent } from '../../books/review-card/review-card.component';
import { MyReviewEditorComponent } from '../../books/my-review-editor/my-review-editor.component';

type State =
  | { kind: 'loading' }
  | { kind: 'not-found' }
  | { kind: 'error' }
  | { kind: 'ready'; reviews: UserPageReview[] };

const PAGE_SIZE = 10;

// A member's reviews at /users/:userName/reviews (#188): "See all" on their user page, and
// "My reviews" in the user menu. Everyone's reviews are visible (#187). One row per book (work):
// the latest review, with a reread's earlier reviews folded under it. Newest first; search, sort
// and the page are in the URL (the shared filter bar and pager). The title opens the book's
// popup when I can see the copy; a review whose copy is gone, or that I can't see, shows the
// work's title as plain text. Rows start closed (the stars only); the round arrow opens one to
// its words and earlier reviews. On my own page each review has ⋮ Edit (the popup's review
// editor, in the row) and Delete.
@Component({
  selector: 'app-user-reviews-page',
  standalone: true,
  templateUrl: './user-reviews-page.component.html',
  styleUrls: ['./user-reviews-page.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgTemplateOutlet, RouterLink, FilterBarComponent, PagerComponent, MenuDirective, ReviewCardComponent, MyReviewEditorComponent],
  host: { class: 'nn-compact' }, // the filter bar's search box as on the other list pages
})
export class UserReviewsPageComponent {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private auth = inject(AuthService);
  private reviewService = inject(ReviewService);
  private bookPopup = inject(BookPopupService);
  private actions = inject(MyReviewActionsService);
  private refresh$ = new BehaviorSubject<void>(undefined);

  readonly sortOptions = USER_REVIEW_SORT_OPTIONS;
  readonly pageSize = PAGE_SIZE;
  readonly fallbackCover = 'assets/images/book-covers/BrownBook.svg';

  readonly userName = toSignal(this.route.paramMap.pipe(map((p) => p.get('userName') ?? '')), {
    initialValue: this.route.snapshot.paramMap.get('userName') ?? '',
  });
  private readonly user = toSignal(this.auth.getCurrentUser(), { initialValue: null });

  /** My own page: edit and delete, and "you" in the words */
  readonly isMe = computed(() => this.user()?.userName?.toLowerCase() === this.userName().toLowerCase());

  readonly state = toSignal(
    combineLatest([this.route.paramMap, this.refresh$]).pipe(
      switchMap(([params]) =>
        this.reviewService.getUserReviews(params.get('userName') ?? '').pipe(
          map((res): State =>
            res.isSuccess && Array.isArray(res.result) ? { kind: 'ready', reviews: res.result } : { kind: 'error' },
          ),
          catchError((err) => of<State>(err?.status === 404 ? { kind: 'not-found' } : { kind: 'error' })),
          startWith<State>({ kind: 'loading' }),
        ),
      ),
    ),
    { initialValue: { kind: 'loading' } as State },
  );

  /** One per book (work), in the order of each one's latest review */
  readonly works = computed((): WorkReviews[] => {
    const s = this.state();
    return s.kind === 'ready' ? groupByWork(s.reviews) : [];
  });

  readonly query = toSignal(this.route.queryParamMap.pipe(map(readUserReviewsQuery)), {
    initialValue: readUserReviewsQuery(this.route.snapshot.queryParamMap),
  });

  readonly rows = computed(() => shownWorkReviews(this.works(), this.query()));
  readonly readTimes = readTimesLabel;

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

  /** The review open in its editor (⋮ Edit) */
  readonly editing = signal<number | null>(null);
  /** The rows opened with their round arrow (by the latest review's id): the words and earlier reviews */
  readonly opened = signal<ReadonlySet<number>>(new Set());

  constructor() {
    // A review saved in the popup (or a book changed there) reloads the list
    this.bookPopup.changed$.pipe(takeUntilDestroyed()).subscribe(() => this.refresh$.next());
  }

  open(review: UserPageReview) {
    if (review.bookId !== null) this.bookPopup.openById(review.bookId);
  }

  /** The round arrow: when there are words or earlier reviews to show */
  canOpen(group: WorkReviews): boolean {
    return !!(group.latest.reviewHeader || group.latest.reviewText) || group.earlier.length > 0;
  }

  isOpen(review: UserPageReview): boolean {
    return this.opened().has(review.id);
  }

  toggle(review: UserPageReview) {
    const next = new Set(this.opened());
    if (!next.delete(review.id)) next.add(review.id);
    this.opened.set(next);
  }

  edit(review: UserPageReview) {
    this.editing.set(review.id);
  }

  async delete(review: UserPageReview) {
    if (await this.actions.delete(review, review.title)) this.reload();
  }

  /** After a save in the editor: the list reloads, and the editor closes */
  reload() {
    this.editing.set(null);
    this.refresh$.next();
  }

  goToPage(page: number) {
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { page: page === 1 ? null : page },
      queryParamsHandling: 'merge',
    });
  }

  // "No reviews match": the search box follows the URL, so this clears it too
  clearSearch() {
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { q: null, page: null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  retry() {
    this.refresh$.next();
  }
}
