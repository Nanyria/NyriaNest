// The sort choices every list uses, so they read the same on every page (#85, 2026-12-03).
// "Newest" and "oldest" go by the list's own date: added (Library, Owned books), lent
// (Loans), returned (Loans' History), asked (Requests), answered (Requests' History),
// friends since (Friends).
// Manage books keeps its own (publication year, Title Z → A), sorted by the API.
export const SORT_NEWEST = { value: 'newest', label: 'Newest first' } as const;
export const SORT_OLDEST = { value: 'oldest', label: 'Oldest first' } as const;
export const SORT_TITLE = { value: 'title', label: 'Title A → Z' } as const;
export const SORT_AUTHOR = { value: 'author', label: 'Author A → Z' } as const;
// Lists of people (Friends): by user name
export const SORT_NAME = { value: 'name', label: 'Name A → Z' } as const;
export const SORT_NAME_DESC = { value: 'name-desc', label: 'Name Z → A' } as const;

/** Newest first · Oldest first · Title A → Z: the lists without an author sort */
export const DATE_AND_TITLE_SORTS = [SORT_NEWEST, SORT_OLDEST, SORT_TITLE];
