// Ratings (#187) are half stars: the API stores and sends 1–10 (1 = ½★, 10 = 5★).
// These turn them into what the UI shows.

/** Half stars → stars: 9 → 4.5 */
export const toStars = (halfStars: number) => halfStars / 2;

/** Half stars as stars with one decimal: 9 → "4.5", 8 → "4.0" */
export const formatStars = (halfStars: number) => toStars(halfStars).toFixed(1);

/** "1 rating", "12 ratings" */
export const ratingCountLabel = (count: number) => `${count} ${count === 1 ? 'rating' : 'ratings'}`;

/** The five star icons for a rating in half stars (rounded to the nearest half): 7 → three
 *  full, a half and an empty one */
export function starIcons(halfStars: number | null): string[] {
  const n = Math.round(halfStars ?? 0);
  return [1, 2, 3, 4, 5].map((star) =>
    n >= star * 2 ? 'bi-star-fill' : n === star * 2 - 1 ? 'bi-star-half' : 'bi-star',
  );
}

/** Half stars as a number of stars: 1 → "½", 2 → "1", 9 → "4½" */
function starsNumber(halfStars: number): string {
  const whole = Math.floor(halfStars / 2);
  return `${whole || ''}${halfStars % 2 === 1 ? '½' : ''}` || '0';
}

/** Half stars in words: 1 → "½ star", 2 → "1 star", 9 → "4½ stars" */
export function halfStarsLabel(halfStars: number): string {
  return `${starsNumber(halfStars)} ${halfStars <= 2 ? 'star' : 'stars'}`;
}

/** What screen readers hear for shown stars (#188): 9 → "4½ of 5 stars" */
export function outOfFiveLabel(halfStars: number): string {
  return `${starsNumber(halfStars)} of 5 stars`;
}

/** A work's average for screen readers (#187): "Rated 4.5 out of 5, 12 ratings", or "No ratings yet" */
export function workRatingLabel(ratingCount: number, averageRating: number | null): string {
  return ratingCount > 0 && averageRating !== null
    ? `Rated ${formatStars(averageRating)} out of 5, ${ratingCountLabel(ratingCount)}`
    : 'No ratings yet';
}
