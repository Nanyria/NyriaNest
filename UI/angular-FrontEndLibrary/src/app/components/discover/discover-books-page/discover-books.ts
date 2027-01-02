import { highestRated, LIBRARY_SORT_OPTIONS, LibrarySort, newArrivals, sortLibraryBooks } from '../../../Helpers/library';
import { BookSort, SORT_AUTHOR, SORT_NEWEST, SORT_OLDEST, SORT_TITLE, sortBooks } from '../../../Helpers/sort-options';
import { LibraryBook } from '../../../Models/interfaces';

/** One of the Library's sort choices, with its label */
const librarySort = (value: LibrarySort) => LIBRARY_SORT_OPTIONS.find((o) => o.value === value)!;

/** What one of Discover's pages of books shows (#219): passed in as the route's data `books` */
export interface DiscoverBooks {
  /** On the wooden panel's plaque */
  heading: string;
  searchPlaceholder: string;
  /** The paper label under each book on the plank */
  tag: 'added' | 'rating';
  sortOptions: { value: LibrarySort; label: string }[];
  defaultSort: LibrarySort;
  /** The page's books, at most `cap`, in the default order */
  pick: (books: LibraryBook[], cap: number) => LibraryBook[];
  /** The picked books in the chosen order */
  sort: (books: LibraryBook[], sort: LibrarySort) => LibraryBook[];
  /** Nothing matches the search or the filters */
  noMatchText: string;
  /** There's nothing to pick from */
  noBooksText: string;
}

/** Discover > Recently added (/discover/new-arrivals): the newest books, newest first */
export const NEW_ARRIVALS: DiscoverBooks = {
  heading: 'Recently added',
  searchPlaceholder: 'Search recently added books',
  tag: 'added',
  sortOptions: [SORT_NEWEST, SORT_OLDEST, SORT_TITLE, SORT_AUTHOR],
  defaultSort: 'newest',
  pick: newArrivals,
  // The picked books come newest first, as sortBooks wants them
  sort: (books, sort) => sortBooks(books, sort as BookSort),
  noMatchText: 'No recently added books match your search or filters.',
  noBooksText: 'There are no books in the Library yet.',
};

/** Discover > Top rated (/discover/favorites): the rated books, highest rated first; while
 *  there are fewer than 100 of them, the unrated ones fill the page after them, newest first */
export const READER_FAVORITES: DiscoverBooks = {
  heading: 'Top rated',
  searchPlaceholder: 'Search top rated books',
  tag: 'rating',
  // The Library's own labels: Highest rated, Most rated, Lowest rated
  sortOptions: [...(['rating', 'popular', 'lowest'] as const).map(librarySort), SORT_TITLE, SORT_AUTHOR],
  defaultSort: 'rating',
  pick: (books, cap) => {
    const rated = highestRated(books.filter((b) => b.ratingCount > 0), cap);
    return [...rated, ...newArrivals(books.filter((b) => b.ratingCount === 0), cap - rated.length)];
  },
  sort: sortLibraryBooks,
  noMatchText: 'No top rated books match your search or filters.',
  noBooksText: 'There are no books in the Library yet.',
};
