// Reading a list page's query from the URL, and its search box (#162). Shared by My books,
// the Reading list, Loans, Requests, Manage books and Friends; free of Angular apart from
// the ParamMap type.
import { ParamMap } from '@angular/router';

/** A number in the URL (?genre=3), or undefined when it's not there */
export function readNumber(p: ParamMap, key: string): number | undefined {
  return p.has(key) ? Number(p.get(key)) : undefined;
}

/** One of the allowed words in the URL (?sort=title); anything else gives the fallback
 *  (undefined when there's none, for a filter that's off) */
export function readChoice<T extends string>(p: ParamMap, key: string, allowed: readonly T[], fallback: T): T;
export function readChoice<T extends string>(p: ParamMap, key: string, allowed: readonly T[]): T | undefined;
export function readChoice<T extends string>(p: ParamMap, key: string, allowed: readonly T[], fallback?: T): T | undefined {
  const value = p.get(key);
  return value !== null && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

/** The search box: true when it's empty, or any field contains it (case ignored) */
export function matchesText(q: string | null | undefined, ...fields: (string | null | undefined)[]): boolean {
  const text = q?.trim().toLowerCase();
  return !text || fields.some((f) => !!f && f.toLowerCase().includes(text));
}
