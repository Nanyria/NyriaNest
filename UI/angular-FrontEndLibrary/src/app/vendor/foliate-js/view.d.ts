// Types for the parts of foliate-js's view.js that NyriaNest uses (see README.md).
// Importing view.js also defines the <foliate-view> element.

export interface TocItem {
  label: string;
  href: string;
  subitems?: TocItem[];
}

export interface FoliateBook {
  metadata?: { title?: string | Record<string, string>; author?: unknown };
  toc?: TocItem[];
  /** The spine; a CFI's section index counts in it */
  sections?: unknown[];
}

/** The `relocate` event's detail: where the reader is now. */
export interface FoliateLocation {
  cfi: string;
  /** How far through the whole book, 0 to 1. */
  fraction: number;
  tocItem?: { label: string; href: string };
}

export interface FoliateRenderer extends HTMLElement {
  setStyles(css: string): void;
  next(): Promise<void>;
  prev(): Promise<void>;
}

export class View extends HTMLElement {
  book?: FoliateBook;
  renderer: FoliateRenderer;
  lastLocation?: FoliateLocation;
  open(book: File | Blob | string): Promise<void>;
  close(): void;
  init(options: { lastLocation?: string; showTextStart?: boolean }): Promise<void>;
  goTo(target: string | number): Promise<unknown>;
  goToFraction(fraction: number): Promise<void>;
  /** Where a CFI or href points; undefined when it can't be read (the error is logged) */
  resolveNavigation(target: string): { index: number } | undefined;
  prev(distance?: number): Promise<void>;
  next(distance?: number): Promise<void>;
  goLeft(): Promise<void>;
  goRight(): Promise<void>;
}

export class ResponseError extends Error {}
export class NotFoundError extends Error {}
export class UnsupportedTypeError extends Error {}
