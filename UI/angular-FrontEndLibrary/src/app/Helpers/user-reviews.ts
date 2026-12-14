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

/**
 * The reviews that match the search, in the chosen sort. The reviews must come newest first,
 * as the API sends them. Old reviews without stars go last in both rating sorts; equal
 * ratings stay newest first.
 */
export function shownUserReviews(reviews: UserPageReview[], query: UserReviewsQuery): UserPageReview[] {
  const rows = reviews.filter((r) => matchesText(query.q, r.title, r.author, r.reviewHeader, r.reviewText));
  switch (query.sort) {
    case 'oldest':
      return [...rows].reverse();
    case 'title':
      return [...rows].sort((a, b) => byText(a.title, b.title));
    case 'rating':
    case 'lowest': {
      const sign = query.sort === 'rating' ? -1 : 1;
      return [...rows].sort((a, b) =>
        a.rating === null || b.rating === null
          ? Number(a.rating === null) - Number(b.rating === null)
          : sign * (a.rating - b.rating),
      );
    }
    default:
      return rows;
  }
}

/** The reviews that are rereads: the work has an earlier review in the list. Reviews newest first. */
export function rereadIds(reviews: UserPageReview[]): Set<number> {
  const seen = new Set<number>();
  const rereads = new Set<number>();
  for (let i = reviews.length - 1; i >= 0; i--) {
    const r = reviews[i];
    if (seen.has(r.workId)) rereads.add(r.id);
    seen.add(r.workId);
  }
  return rereads;
}
