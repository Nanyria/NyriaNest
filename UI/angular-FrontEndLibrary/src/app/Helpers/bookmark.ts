import { ILoggedInUser, LibraryBook } from '../Models/interfaces';
import { ReadingStateDisplayNames } from './Enums/enum';
import { BOOKMARK_ICONS, keepsOnReadingList } from './reading-state';

// The bookmark on a book (#67, #64): the covers' ribbon and Home's Recently added rows.
// On the reading list it shows my reading state's bookmark; off it an outline. A book I'm
// Reading or have Read stays on the list, so its bookmark opens the book instead (the
// popup's menu changes the state); any other bookmark adds or removes it.

/** Reading or Read: on the list for good, so a click opens the book */
export function isKept(book: LibraryBook, user: ILoggedInUser | null): boolean {
  return !!user && keepsOnReadingList(book.readingState);
}

/** On my list; a book I'm reading or have read always is, even before the user is fetched again */
export function isBookmarked(book: LibraryBook, user: ILoggedInUser | null): boolean {
  return isKept(book, user) || (user?.readList?.some((item) => +item.bookId === +book.bookId) ?? false);
}

/** The icon: an outline off the list, on it my reading state's bookmark */
export function bookmarkIcon(book: LibraryBook, user: ILoggedInUser | null): string {
  return isBookmarked(book, user) ? BOOKMARK_ICONS[book.readingState] : 'bi-bookmark';
}

/** On hover: on the list, which state it's in */
export function bookmarkTitle(book: LibraryBook, user: ILoggedInUser | null): string {
  const state = ReadingStateDisplayNames[book.readingState];
  if (isKept(book, user)) return `On your reading list: ${state}. Click to change`;
  return isBookmarked(book, user) ? `On your reading list: ${state}` : 'Add to reading list';
}

/** For screen readers: what a click does */
export function bookmarkLabel(book: LibraryBook, user: ILoggedInUser | null): string {
  if (isKept(book, user)) return `Reading list: ${ReadingStateDisplayNames[book.readingState]}. Open the book to change it`;
  return (isBookmarked(book, user) ? 'Remove from' : 'Add to') + ' reading list';
}
