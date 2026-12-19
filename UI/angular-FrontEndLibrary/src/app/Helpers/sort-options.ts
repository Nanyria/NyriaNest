// The sort choices every list uses, so they read the same on every page (#85, 2026-12-03).
// "Newest" and "oldest" go by the list's own date: added (Library, Owned books), lent
// (Loans), returned (Loans' History), asked (Requests), answered (Requests' History),
// friends since (Friends).
// Manage books keeps its own (publication year, Title Z → A), sorted by the API.
export const SORT_NEWEST = { value: 'newest', label: 'Newest first' } as const;
export const SORT_OLDEST = { value: 'oldest', label: 'Oldest first' } as const;
export const SORT_TITLE = { value: 'title', label: 'Title A → Z' } as const;
export const SORT_AUTHOR = { value: 'author', label: 'Author A → Z' } as const;
// The Reading list (#64): by when I last read the book
export const SORT_RECENTLY_READ = { value: 'recent', label: 'Recently read' } as const;
// Lists of people (Friends): by user name
export const SORT_NAME = { value: 'name', label: 'Name A → Z' } as const;
export const SORT_NAME_DESC = { value: 'name-desc', label: 'Name Z → A' } as const;

/** Newest first · Oldest first · Title A → Z: the lists without an author sort */
export const DATE_AND_TITLE_SORTS = [SORT_NEWEST, SORT_OLDEST, SORT_TITLE];

/** A → Z for titles, authors and names: English rules, case and accents ignored
 *  (so "Åsa" sorts with A, and "dune" next to "Dune"). Every list sorts text this way. */
export const byText = (a: string, b: string) => a.localeCompare(b, 'en', { sensitivity: 'base' });

/** The shared sorts of a book list, as written in the URL */
export const BOOK_SORTS = ['newest', 'oldest', 'title', 'author'] as const;
export type BookSort = (typeof BOOK_SORTS)[number];

/**
 * A book list in one of the shared sorts. The rows must come newest first (by the list's
 * own date), so Oldest first is the same list reversed. Author A → Z ties go by title.
 */
export function sortBooks<T extends { title: string; author: string }>(rows: T[], sort: BookSort): T[] {
  if (sort === 'title') return [...rows].sort((a, b) => byText(a.title, b.title));
  if (sort === 'author') return [...rows].sort((a, b) => byText(a.author, b.author) || byText(a.title, b.title));
  return sort === 'oldest' ? [...rows].reverse() : rows;
}
