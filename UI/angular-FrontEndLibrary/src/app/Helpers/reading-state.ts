// A reader's own reading state (#137) in lists and filters: the words in the URL
// (?reading=), and how a row says it. Free of Angular, like the other list helpers.
import { ReadingStateDisplayNames, ReadingStateEnum } from './Enums/enum';

/** ?reading= words, in the order the filter shows them */
export const READING_FILTERS = ['to-read', 'reading', 'read'] as const;
export type ReadingFilter = (typeof READING_FILTERS)[number];

export const READING_FILTER_STATES: Record<ReadingFilter, ReadingStateEnum> = {
  'to-read': ReadingStateEnum.NotStarted,
  reading: ReadingStateEnum.Reading,
  read: ReadingStateEnum.Read,
};

export const readingFilterLabel = (f: ReadingFilter): string => ReadingStateDisplayNames[READING_FILTER_STATES[f]];

/** The toast after setting it, in the book popup and on My owned books */
export function readingStateSavedMessage(title: string, state: ReadingStateEnum): string {
  return `Marked "${title}" as ${ReadingStateDisplayNames[state]}.`;
}

/** The menu's "Mark as …" choices: the states it isn't in */
export const otherReadingStates = (state: ReadingStateEnum): ReadingStateEnum[] =>
  [ReadingStateEnum.NotStarted, ReadingStateEnum.Reading, ReadingStateEnum.Read].filter((s) => s !== state);

/** How far into an e-book, e.g. "42%"; null when no place is saved or it's not being read */
export function readingPercent(state: ReadingStateEnum, fraction: number | null): string | null {
  if (state !== ReadingStateEnum.Reading || fraction === null) return null;
  return `${Math.round(fraction * 100)}%`;
}

/** The bookmark's icon by my reading state, while the book is on the reading list (#67): the
 *  popup's bookmark and its menu, the covers' ribbon and the Reading list's cards. Reading is
 *  amber and Read green (the theme's nn-reading--…) */
/** #64: a book I'm reading or have read stays on my reading list; only a To read one can be taken off */
export const keepsOnReadingList = (state: ReadingStateEnum | null | undefined): boolean =>
  state === ReadingStateEnum.Reading || state === ReadingStateEnum.Read;

export const BOOKMARK_ICONS: Record<ReadingStateEnum, string> = {
  [ReadingStateEnum.NotStarted]: 'bi-bookmark-fill',
  [ReadingStateEnum.Reading]: 'bi-bookmark-star-fill nn-reading--reading',
  [ReadingStateEnum.Read]: 'bi-bookmark-check-fill nn-reading--read',
};
