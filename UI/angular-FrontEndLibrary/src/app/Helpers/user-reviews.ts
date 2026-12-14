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

export interface UserReviewsQuery {
  q: string;
  sort: UserReviewSort;
  page: number;
}

export function readUserReviewsQuery(p: ParamMap): UserReviewsQuery {
  return {
    q: p.get('q') ?? '',
    sort: readChoice(p, 'sort', USER_REVIEW_SORTS, 'newest'),
    page: Math.max(1, Math.floor(readNumber(p, 'page') ?? 1) || 1),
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

/**
 * The works that match the search, in the chosen sort. The search looks at the title, the
 * author and the words of every review of the work; the sorts go by the latest review.
 * Old reviews without stars go last in both rating sorts; equal ratings stay newest first.
 */
export function shownWorkReviews(groups: WorkReviews[], query: UserReviewsQuery): WorkReviews[] {
  const rows = groups.filter((g) =>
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
