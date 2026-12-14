// A user's reviews (#188, /users/:userName/reviews): reading the page's query from the URL,
// the search and the sorts. Free of Angular apart from the ParamMap type.
import { ParamMap } from '@angular/router';
import { UserPageReview } from '../Models/interfaces';
import { matchesText, readChoice, readNumber } from './list-query';
import { SORT_NEWEST, SORT_OLDEST, SORT_TITLE, byText } from './sort-options';

export const USER_REVIEW_SORTS = ['newest', 'oldest', 'rating', 'lowest', 'title'] as const;
export type UserReviewSort = (typeof USER_REVIEW_SORTS)[number];

// The Library's words for the rating sorts
export const USER_REVIEW_SORT_OPTIONS = [
  SORT_NEWEST,
  SORT_OLDEST,
  { value: 'rating', label: 'Highest rated' },
  { value: 'lowest', label: 'Lowest rated' },
  SORT_TITLE,
];

/** The stat cards: full reviews (with words) or ratings only (stars only) */
export const REVIEW_KINDS = ['full', 'stars'] as const;
export type ReviewKind = (typeof REVIEW_KINDS)[number];

/** The Rating filter: at least this many stars (5 = exactly five) */
export const RATING_FILTERS = ['5', '4', '3', '2', '1'] as const;
export type RatingFilter = (typeof RATING_FILTERS)[number];

export const RATING_FILTER_OPTIONS = RATING_FILTERS.map((value) => ({
  value,
  label: value === '5' ? '5 stars' : `${value}+ stars`,
}));

export interface UserReviewsQuery {
  q: string;
  sort: UserReviewSort;
  page: number;
  kind?: ReviewKind;
  rating?: RatingFilter;
  rereads: boolean;
}

export function readUserReviewsQuery(p: ParamMap): UserReviewsQuery {
  return {
    q: p.get('q') ?? '',
    sort: readChoice(p, 'sort', USER_REVIEW_SORTS, 'newest'),
    page: Math.max(1, Math.floor(readNumber(p, 'page') ?? 1) || 1),
    kind: readChoice(p, 'kind', REVIEW_KINDS),
    rating: readChoice(p, 'rating', RATING_FILTERS),
    rereads: p.get('rereads') === 'only',
  };
}

/** One work's reviews by this user: the newest is the main one, the others are rereads' earlier
 *  reviews (#188). Only the latest counts in the work's average (#187), so it leads. */
export interface WorkReviews {
  workId: number;
  latest: UserPageReview;
  /** Newest first */
  earlier: UserPageReview[];
}

/** The reviews grouped by work, in the order of each work's newest review. Reviews newest first. */
export function groupByWork(reviews: UserPageReview[]): WorkReviews[] {
  const groups = new Map<number, WorkReviews>();
  for (const r of reviews) {
    const group = groups.get(r.workId);
    if (group) group.earlier.push(r);
    else groups.set(r.workId, { workId: r.workId, latest: r, earlier: [] });
  }
  return [...groups.values()];
}

/** A full review has a heading or text; one with only stars is "ratings only" */
export function hasWords(review: UserPageReview): boolean {
  return !!(review.reviewHeader?.trim() || review.reviewText?.trim());
}

/** The row's kind goes by its latest review, which is what the row shows */
export function kindOf(group: WorkReviews): ReviewKind {
  return hasWords(group.latest) ? 'full' : 'stars';
}

function matchesRating(rating: number | null, filter: RatingFilter | undefined): boolean {
  if (!filter) return true;
  if (rating === null) return false;
  return filter === '5' ? rating === 10 : rating >= Number(filter) * 2;
}

/**
 * The works that match the search and filters, in the chosen sort. The search looks at the
 * title, the author and the words of every review of the work; the filters and sorts go by
 * the latest review. Old reviews without stars go last in both rating sorts; equal ratings
 * stay newest first.
 */
export function shownWorkReviews(groups: WorkReviews[], query: UserReviewsQuery): WorkReviews[] {
  const rows = groups.filter(
    (g) =>
      (!query.kind || kindOf(g) === query.kind) &&
      matchesRating(g.latest.rating, query.rating) &&
      (!query.rereads || g.earlier.length > 0) &&
      [g.latest, ...g.earlier].some((r) => matchesText(query.q, r.title, r.author, r.reviewHeader, r.reviewText)),
  );
  switch (query.sort) {
    case 'oldest':
      return [...rows].reverse();
    case 'title':
      return [...rows].sort((a, b) => byText(a.latest.title, b.latest.title));
    case 'rating':
    case 'lowest': {
      const sign = query.sort === 'rating' ? -1 : 1;
      return [...rows].sort((a, b) => {
        const x = a.latest.rating;
        const y = b.latest.rating;
        return x === null || y === null ? Number(x === null) - Number(y === null) : sign * (x - y);
      });
    }
    default:
      return rows;
  }
}

/** "Read twice", "Read 3 times": how many reviews the work has; null for one */
export function readTimesLabel(group: WorkReviews): string | null {
  const times = group.earlier.length + 1;
  return times === 1 ? null : times === 2 ? 'Read twice' : `Read ${times} times`;
}

export interface ReviewCounts {
  all: number;
  full: number;
  stars: number;
  /** The average of the latest ratings, in stars (e.g. 3.5); null when none has stars */
  average: number | null;
  /** How many latest ratings fall on 5★ … 1★ (½ counts with 1★, 4½ with 4★), 5★ first */
  bars: { stars: number; count: number; percent: number }[];
}

/** The stat cards, one per book (work), by its latest review: only it counts, as in the
 *  work's own average (#187) */
export function reviewCounts(groups: WorkReviews[]): ReviewCounts {
  const ratings = groups.map((g) => g.latest.rating).filter((r): r is number => r !== null);
  const full = groups.filter((g) => kindOf(g) === 'full').length;
  const perStar = [5, 4, 3, 2, 1].map((stars) => ({
    stars,
    count: ratings.filter((r) => Math.max(1, Math.floor(r / 2)) === stars).length,
  }));
  return {
    all: groups.length,
    full,
    stars: groups.length - full,
    average: ratings.length ? ratings.reduce((a, b) => a + b, 0) / ratings.length / 2 : null,
    bars: perStar.map((b) => ({ ...b, percent: ratings.length ? (b.count / ratings.length) * 100 : 0 })),
  };
}
