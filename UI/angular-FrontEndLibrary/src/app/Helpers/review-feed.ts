// Discover > Reviews (#194, /discover/reviews): reading the page's query from the URL and the
// sorts. The server filters and pages, so the URL goes straight to getFeed. Free of Angular
// apart from the ParamMap type.
import { ParamMap } from '@angular/router';
import { ReviewFeedQuery, ReviewFeedSort } from '../Models/interfaces';
import { readChoice, readNumber } from './list-query';
import { SORT_NEWEST } from './sort-options';
import { RATING_FILTERS } from './user-reviews';

export const REVIEW_FEED_SORTS: readonly ReviewFeedSort[] = ['rating', 'newest', 'reviews'];

/** Top rated first: the server's default, so it never shows in the URL */
export const REVIEW_FEED_SORT_OPTIONS = [
  { value: 'rating', label: 'Top rated' },
  SORT_NEWEST,
  { value: 'reviews', label: 'Most reviewed' },
];

/**
 * The URL's query for getFeed. The URL carries only what differs from the defaults (everyone,
 * full reviews only, read books hidden, Top rated, page 1), and so does the result: anything
 * unknown is left out, so a hand-typed URL can't turn into a 400.
 */
export function readReviewFeedQuery(p: ParamMap): ReviewFeedQuery {
  const query: ReviewFeedQuery = {};
  const q = p.get('q')?.trim();
  if (q) query.q = q;

  const rating = readChoice(p, 'rating', RATING_FILTERS);
  if (rating) query.rating = Number(rating);

  const genre = readNumber(p, 'genre');
  if (genre !== undefined && Number.isInteger(genre) && genre > 0) query.genre = genre;

  if (p.get('from') === 'friends') query.from = 'friends';
  if (p.get('includeRatingsOnly') === 'true') query.includeRatingsOnly = true;
  if (p.get('includeRead') === 'true') query.includeRead = true;

  const sort = readChoice(p, 'sort', REVIEW_FEED_SORTS);
  if (sort && sort !== 'rating') query.sort = sort;

  const page = Math.floor(readNumber(p, 'page') ?? 1);
  if (page > 1) query.page = page;
  return query;
}

/** Any filter or search on (the sort and page aren't filters): for "No reviews match the filters" */
export function hasFeedFilters(query: ReviewFeedQuery): boolean {
  return !!(query.q || query.rating || query.genre !== undefined || query.from || query.includeRatingsOnly || query.includeRead);
}
