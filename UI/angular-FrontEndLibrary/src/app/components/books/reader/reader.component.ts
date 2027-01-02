import {
  ChangeDetectionStrategy, Component, DestroyRef, computed, ElementRef, HostListener, NgZone, inject, signal, viewChild,
} from '@angular/core';
import { Location, NgTemplateOutlet } from '@angular/common';
import { ActivatedRoute } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { catchError, forkJoin, of } from 'rxjs';
import { BookService } from '../../../Services/book.services';
import { MenuDirective } from '../../layout/menu/menu.directive';
import { ReadingModeService } from '../../../Services/reading-mode.service';
import type { ReaderState } from '../../../Helpers/reader';
import type { ReadingPlace } from '../../../Models/interfaces';
import type { FoliateLocation, TocItem, View } from '../../../vendor/foliate-js/view.js';
import { TipDirective } from '../../layout/tip/tip.directive';

type ReaderStatus = 'loading' | 'ready' | 'no-file' | 'forbidden' | 'error';
type FontSize = 'small' | 'medium' | 'large';

const FONT_SIZES: Record<FontSize, number> = { small: 90, medium: 100, large: 125 };
const FONT_SIZE_KEY = 'nn-reader-font-size';
/** Where #27 kept the place, in this browser only: moved to the server once, then removed */
const positionKey = (bookId: string) => `nn-reader-position:${bookId}`;
/** Turning pages saves the place this long after the last turn */
const SAVE_DELAY_MS = 3000;

// The in-app EPUB reader (#27), at /read/:bookId. The file comes from
// GET api/Book/{id}/epub/read through HttpClient (so the login token goes along) and is
// shown by foliate-js (src/app/vendor/foliate-js), loaded only when this page opens.
// Scripts inside the EPUB are blocked by the app's Content-Security-Policy (index.html):
// foliate-js's iframes can't block them themselves.
// Where I stopped is saved on the server (#179): PUT api/Book/{id}/progress as soon as the book
// opens (which makes a Not started book Reading), a few seconds after turning pages, on leaving the
// reader, and with a keepalive fetch when the tab is hidden or closed. Opening reads it back
// (GET …/progress) and goes to the CFI, or how far in when the CFI doesn't fit the file (it was
// replaced), or the start. A place #27 left in localStorage is used when the server has none:
// the save on opening sends it, and the copy is removed once the server has a place.
@Component({
  selector: 'app-reader',
  standalone: true,
  imports: [TipDirective, NgTemplateOutlet, MenuDirective],
  templateUrl: './reader.component.html',
  styleUrl: './reader.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ReaderComponent {
  private readonly books = inject(BookService);
  private readonly location = inject(Location);
  private readonly zone = inject(NgZone);
  /** The app's topbar and bottom bar are hidden while reading; the bar can bring them back */
  readonly readingMode = inject(ReadingModeService);
  readonly appMenuLabel = computed(() => (this.readingMode.appMenuShown() ? "Hide NyriaNest's menu" : "Show NyriaNest's menu"));
  private readonly bookId = inject(ActivatedRoute).snapshot.paramMap.get('bookId') ?? '';
  private readonly stage = viewChild.required<ElementRef<HTMLElement>>('stage');
  private readonly menuButton = viewChild<ElementRef<HTMLButtonElement>>('menuButton');
  private readonly sizeButton = viewChild<ElementRef<HTMLButtonElement>>('sizeButton');

  readonly status = signal<ReaderStatus>('loading');
  readonly title = signal('');
  readonly author = signal('');
  readonly toc = signal<TocItem[]>([]);
  readonly tocOpen = signal(false);
  /** The bar with the title, text size and contents: closed, so the book gets the whole height */
  readonly barOpen = signal(false);
  readonly chapter = signal('');
  readonly percent = signal<number | null>(null);
  /** "1 Joost · 42%", or whichever of the two is known */
  readonly where = computed(() =>
    [this.chapter(), this.percent() === null ? '' : `${this.percent()}%`].filter(Boolean).join(' · '));
  /** Why the book isn't showing; loading has its own line */
  readonly messages: Partial<Record<ReaderStatus, string>> = {
    'no-file': 'This e-book has no file yet.',
    forbidden: "You can't read this e-book.",
    error: "The e-book couldn't be opened. Please try again later.",
  };
  readonly fontSize = signal<FontSize>(readFontSize());
  readonly fontSizes: { value: FontSize; label: string }[] = [
    { value: 'small', label: 'Small' },
    { value: 'medium', label: 'Medium' },
    { value: 'large', label: 'Large' },
  ];

  private view?: View;
  private destroyed = false;

  // The place not saved yet, and the last one that was
  private unsavedPlace: ReadingPlace | null = null;
  private savedCfi: string | null = null;
  private openingSaved = false;
  private saveTimer?: ReturnType<typeof setTimeout>;

  constructor() {
    this.readingMode.start();

    const state = (this.location.getState() ?? {}) as ReaderState;
    this.title.set(state.title ?? '');
    this.author.set(state.author ?? '');

    // The place is fetched alongside the file; if that fails, the book still opens (at the start)
    const load = forkJoin([
      this.books.readEpub(this.bookId),
      this.books.getReadingPlace(this.bookId).pipe(catchError(() => of(null))),
    ]).subscribe({
      next: ([buffer, place]) => void this.open(buffer, place),
      error: (err: HttpErrorResponse) =>
        this.status.set(err.status === 404 ? 'no-file' : err.status === 403 ? 'forbidden' : 'error'),
    });

    inject(DestroyRef).onDestroy(() => {
      this.destroyed = true;
      this.savePlace(); // leaving the reader
      this.readingMode.stop();
      load.unsubscribe();
      this.view?.close();
      this.view?.remove();
    });
  }

  back() {
    this.location.back();
  }

  prev() {
    void this.view?.goLeft();
  }

  next() {
    void this.view?.goRight();
  }

  // The bar opens over the book from the menu button; its first tool gets the focus.
  // It closes from its own button, on Esc, or on a click in the book (wired in open()).
  openBar() {
    this.barOpen.set(true);
    this.focusLater(this.sizeButton);
  }

  toggleAppMenu() {
    this.readingMode.appMenuShown.update((shown) => !shown);
  }

  closeBar(returnFocus = true) {
    if (!this.barOpen()) return;
    this.barOpen.set(false);
    if (returnFocus) this.focusLater(this.menuButton);
  }

  // Contents takes over from the bar, and is left by picking a chapter, its close button or Esc
  openToc() {
    this.barOpen.set(false);
    this.tocOpen.set(true);
  }

  closeToc() {
    this.tocOpen.set(false);
    this.focusLater(this.menuButton);
  }

  // After the next render, as the button may only just have appeared
  private focusLater(button: () => ElementRef<HTMLElement> | undefined) {
    setTimeout(() => button()?.nativeElement.focus());
  }

  goTo(item: TocItem) {
    this.tocOpen.set(false);
    void this.view?.goTo(item.href);
  }

  setFontSize(size: FontSize) {
    this.fontSize.set(size);
    localStorage.setItem(FONT_SIZE_KEY, size);
    this.view?.renderer.setStyles(bookCss(size));
  }

  // The tab is hidden or closed: a normal request may be cut off, so keepalive.
  // (Hidden comes first when a tab closes, and also covers a phone switching apps.)
  @HostListener('document:visibilitychange')
  onVisibilityChange() {
    if (document.visibilityState === 'hidden') this.saveOnExit();
  }

  @HostListener('window:pagehide')
  saveOnExit() {
    const place = this.takeUnsavedPlace();
    if (place) this.books.saveReadingPlaceOnExit(this.bookId, place);
  }

  // Keys while the page (not the book) has the focus; the book's own frames are wired in open()
  @HostListener('document:keydown', ['$event'])
  onKey(event: KeyboardEvent) {
    this.handleKey(event);
  }

  // Esc closes the contents, else the bar; the arrow keys turn pages
  private handleKey(event: KeyboardEvent) {
    if (this.status() !== 'ready' || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'Escape') {
      if (this.tocOpen()) this.zone.run(() => this.closeToc());
      else if (this.barOpen()) this.zone.run(() => this.closeBar());
    } else if (event.key === 'ArrowLeft') this.zone.run(() => this.prev());
    else if (event.key === 'ArrowRight') this.zone.run(() => this.next());
  }

  private async open(buffer: ArrayBuffer, place: ReadingPlace | null) {
    try {
      // foliate-js renders and listens a lot; keep that out of Angular's change detection.
      // Signals set from in there still update the page.
      await this.zone.runOutsideAngular(async () => {
        await import('../../../vendor/foliate-js/view.js');
        if (this.destroyed) return;

        const view = document.createElement('foliate-view') as View;
        view.style.cssText = 'display: block; width: 100%; height: 100%';
        this.stage().nativeElement.append(view);
        this.view = view;

        view.addEventListener('relocate', (e) => this.onRelocate((e as CustomEvent<FoliateLocation>).detail));
        // Each section is its own frame: keys have to be caught there too, and a click
        // in the book closes the bar
        view.addEventListener('load', (e) => {
          const doc = (e as CustomEvent<{ doc: Document }>).detail.doc;
          doc.addEventListener('keydown', (event) => this.handleKey(event));
          doc.addEventListener('click', () => this.zone.run(() => this.closeBar(false)));
        });

        await view.open(new File([buffer], 'book.epub', { type: 'application/epub+zip' }));
        if (this.destroyed) return;

        const metadata = view.book?.metadata;
        if (!this.title()) this.title.set(textOf(metadata?.title));
        if (!this.author()) this.author.set(authorOf(metadata?.author));
        this.toc.set(view.book?.toc ?? []);
        // Pages closer together than foliate-js's defaults (720px, 7%): shorter lines, and
        // the two pages read as an open book. The 40px margins above and below hold the
        // back and menu buttons and "chapter · %"
        view.renderer.setAttribute('max-inline-size', '640px');
        view.renderer.setAttribute('gap', '5%');
        view.renderer.setAttribute('margin', '40px');
        view.renderer.setStyles(bookCss(this.fontSize()));

        await goToPlace(view, place ?? this.placeFromBrowser());
      });
      if (!this.destroyed) this.status.set('ready');
    } catch {
      if (!this.destroyed) this.status.set('error');
    }
  }

  private onRelocate(location: FoliateLocation) {
    if (location.cfi) {
      this.placeChanged({ cfi: location.cfi, fraction: Math.min(1, Math.max(0, location.fraction ?? 0)) });
    }
    this.chapter.set(location.tocItem?.label?.trim() ?? '');
    this.percent.set(typeof location.fraction === 'number' ? Math.round(location.fraction * 100) : null);
  }

  // The first place (the book just opened) is saved at once, the rest a few seconds after the last turn
  private placeChanged(place: ReadingPlace) {
    this.unsavedPlace = place;
    clearTimeout(this.saveTimer);
    if (!this.openingSaved) {
      this.openingSaved = true;
      this.savePlace();
    } else {
      this.saveTimer = setTimeout(() => this.savePlace(), SAVE_DELAY_MS);
    }
  }

  private savePlace() {
    const place = this.takeUnsavedPlace();
    if (!place) return;
    // Nothing to tell the reader if it fails: keep it unsaved (unless they've moved on), so the
    // next save or leaving the reader tries again
    this.books.saveReadingPlace(this.bookId, place).subscribe({
      // The server has my place now: #27's copy in this browser isn't needed
      next: () => localStorage.removeItem(positionKey(this.bookId)),
      error: () => {
        this.savedCfi = null;
        this.unsavedPlace ??= place;
      },
    });
  }

  /** #27's place in this browser, for a book the server has no place for yet. Only the CFI was
   *  kept; how far in comes with the first save. */
  private placeFromBrowser(): ReadingPlace | null {
    const cfi = localStorage.getItem(positionKey(this.bookId));
    return cfi ? { cfi, fraction: 0 } : null;
  }

  /** The place to save, if it moved since the last save; counts it as saved */
  private takeUnsavedPlace(): ReadingPlace | null {
    clearTimeout(this.saveTimer);
    const place = this.unsavedPlace;
    this.unsavedPlace = null;
    if (!place || place.cfi === this.savedCfi) return null;
    this.savedCfi = place.cfi;
    return place;
  }
}

// Open at my place: the CFI if it still fits the file, else how far in (the EPUB may have been
// replaced), else the start. foliate-js logs a CFI it can't read and starts from the beginning, so
// check it first; one that points past the book's sections is from another version of the file.
async function goToPlace(view: View, place: ReadingPlace | null) {
  if (place) {
    const target = view.resolveNavigation(place.cfi);
    const sections = view.book?.sections?.length ?? 0;
    if (target && target.index >= 0 && target.index < sections) {
      try {
        await view.init({ lastLocation: place.cfi });
        return;
      } catch {
        // Fits the spine but not the page: how far in, below
      }
    }
    if (place.fraction > 0) {
      try {
        await view.goToFraction(place.fraction);
        return;
      } catch {
        // The start, below
      }
    }
  }
  await view.init({});
}

function readFontSize(): FontSize {
  const stored = localStorage.getItem(FONT_SIZE_KEY);
  return stored === 'small' || stored === 'large' ? stored : 'medium';
}

// The CSS foliate-js puts into the book's pages
function bookCss(size: FontSize): string {
  return `html { font-size: ${FONT_SIZES[size]}% !important; }`;
}

// EPUB metadata can be a plain string or one per language
function textOf(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object') return Object.values(value as Record<string, string>)[0] ?? '';
  return '';
}

// One author or several, each a name or { name }
function authorOf(value: unknown): string {
  const list = Array.isArray(value) ? value : value ? [value] : [];
  return list
    .map((a) => (a && typeof a === 'object' && 'name' in a ? textOf((a as { name: unknown }).name) : textOf(a)))
    .filter(Boolean)
    .join(', ');
}
