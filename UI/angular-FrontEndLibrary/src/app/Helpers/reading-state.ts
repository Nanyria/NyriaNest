// A reader's own reading state (#137) in lists and filters: the words in the URL
// (?reading=), and how a row says it. Free of Angular, like the other list helpers.
import { ReadingStateDisplayNames, ReadingStateEnum } from './Enums/enum';

/** ?reading= words, in the order the filter shows them */
export const READING_FILTERS = ['not-started', 'reading', 'read'] as const;
export type ReadingFilter = (typeof READING_FILTERS)[number];

export const READING_FILTER_STATES: Record<ReadingFilter, ReadingStateEnum> = {
  'not-started': ReadingStateEnum.NotStarted,
  reading: ReadingStateEnum.Reading,
  read: ReadingStateEnum.Read,
};

export const readingFilterLabel = (f: ReadingFilter): string => ReadingStateDisplayNames[READING_FILTER_STATES[f]];

/** The toast after setting it, in the book popup and on My owned books */
export function readingStateSavedMessage(title: string, state: ReadingStateEnum): string {
  return state === ReadingStateEnum.NotStarted
    ? `"${title}" is back to Not started.`
    : `Marked "${title}" as ${ReadingStateDisplayNames[state]}.`;
}

/** The menu's "Mark as …" choices: the states it isn't in */
export const otherReadingStates = (state: ReadingStateEnum): ReadingStateEnum[] =>
  [ReadingStateEnum.NotStarted, ReadingStateEnum.Reading, ReadingStateEnum.Read].filter((s) => s !== state);

/** How far into an e-book, e.g. "42%"; null when no place is saved or it's not being read */
export function readingPercent(state: ReadingStateEnum, fraction: number | null): string | null {
  if (state !== ReadingStateEnum.Reading || fraction === null) return null;
  return `${Math.round(fraction * 100)}%`;
}
