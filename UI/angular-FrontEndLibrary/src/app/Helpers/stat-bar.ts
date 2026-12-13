// The bar under a counter (nn-stat__bar): how much of a limit is used, e.g. sharing
// with 3 of 10 friends. Used on Friends and My owned books (#87).

/** The bar's width in %: 0 when nothing is used, at least 2 so one is visible, at most 100 */
export function barPercent(used: number, limit: number): number {
  if (limit <= 0 || used <= 0) return 0;
  return Math.min(100, Math.max(2, (used / limit) * 100));
}
