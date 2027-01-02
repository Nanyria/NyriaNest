import {
  AfterViewInit,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  ElementRef,
  Input,
  OnDestroy,
  ViewChild,
} from '@angular/core';

// Horizontal row that scrolls sideways, with gold-framed diamond arrows and faded edges
// where more content is hidden. Used for the genre cards, the book shelves and the chips.
// snap: one item at a time (the user page's reviews, #188; Discover's latest reviews); each
// arrow moves one item, and the edges don't fade. Its items have scroll-snap-align: start.
//
// Endless: when the row is wider than the strip, it has no ends. The items themselves are
// moved, not copied (a copy's links and buttons wouldn't work): CSS order takes an item that
// is out of sight at one end to the other end, and the scroll position moves with it, so
// nothing in view jumps. When the scrolling stops, the items out of sight are shared out
// evenly between the two sides; an arrow first brings over as many as its step needs.
// The items are the children of the first element, going down through single wrappers
// (such as a <ul>), that has more than one; that list must be a flex row.
@Component({
  selector: 'app-scroll-strip',
  standalone: true,
  templateUrl: './scroll-strip.component.html',
  styleUrls: ['./scroll-strip.component.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
})
export class ScrollStripComponent implements AfterViewInit, OnDestroy {
  @Input() label = ''; // accessible name of the scroll area
  @Input() snap = false;
  @Input() prevLabel = 'Scroll left'; // the arrows' accessible names, e.g. 'Previous books'
  @Input() nextLabel = 'Scroll right';
  @ViewChild('viewport', { static: true }) viewport!: ElementRef<HTMLElement>;
  canScrollLeft = false;
  canScrollRight = false;

  private resizeObserver?: ResizeObserver;
  private mutationObserver?: MutationObserver;
  private settleTimer?: ReturnType<typeof setTimeout>;
  private items: HTMLElement[] = []; // in the page's order
  private shift = 0; // how many items, from the front of that order, now stand at the back

  constructor(private cdr: ChangeDetectorRef) {}

  ngAfterViewInit() {
    // The content arrives later (books load async) and the strip resizes with
    // the window, so watch both instead of measuring once
    const el = this.viewport.nativeElement;
    // The first call comes at once: it also finds items that were there from the start, which
    // the MutationObserver never sees arrive
    this.resizeObserver = new ResizeObserver(() => {
      this.refresh();
      this.settle();
    });
    this.resizeObserver.observe(el);
    this.mutationObserver = new MutationObserver(() => this.refresh());
    this.mutationObserver.observe(el, { childList: true, subtree: true });
  }

  ngOnDestroy() {
    this.resizeObserver?.disconnect();
    this.mutationObserver?.disconnect();
    clearTimeout(this.settleTimer);
  }

  updateArrows() {
    const el = this.viewport.nativeElement;
    const loops = this.loops();
    const left = loops || el.scrollLeft > 1;
    const right = loops || el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
    if (left !== this.canScrollLeft || right !== this.canScrollRight) {
      this.canScrollLeft = left;
      this.canScrollRight = right;
      this.cdr.detectChanges();
    }
  }

  onScroll() {
    this.updateArrows();
    // Browsers without the scrollend event: settle once the scrolling has paused
    if (!('onscrollend' in window)) {
      clearTimeout(this.settleTimer);
      this.settleTimer = setTimeout(() => this.settle(), 150);
    }
  }

  // The scrolling has stopped (or the strip has resized): share the items out of sight out
  // between the two sides, so there is more to scroll to either way
  settle() {
    clearTimeout(this.settleTimer);
    if (this.loops()) {
      for (let guard = this.items.length; guard > 0; guard--) {
        const { left, right } = this.hidden();
        if (left - right > 1) this.rotate(1);
        else if (right - left > 1) this.rotate(-1);
        else break;
      }
    }
    this.updateArrows();
  }

  scroll(direction: 1 | -1) {
    const el = this.viewport.nativeElement;
    const step = this.snap ? this.itemStep() : el.clientWidth * 0.8;
    if (this.loops()) {
      // Bring items over from the other end until there is room for the whole step
      for (let guard = this.items.length; guard > 0; guard--) {
        const room = direction === 1 ? el.scrollWidth - el.clientWidth - el.scrollLeft : el.scrollLeft;
        if (room >= step - 1) break;
        const { left, right } = this.hidden();
        if ((direction === 1 ? left : right) === 0) break;
        this.rotate(direction);
      }
    }
    el.scrollBy({ left: direction * step, behavior: 'smooth' });
  }

  // The page's items changed (loaded, filtered, a chip added): start again from the first
  private refresh() {
    const items = this.findItems();
    if (items.length !== this.items.length || items.some((item, i) => item !== this.items[i])) {
      this.items.forEach((item) => item.style.removeProperty('order'));
      this.items = items;
      this.shift = 0;
      this.viewport.nativeElement.scrollLeft = 0;
      this.settle();
    } else {
      this.updateArrows();
    }
  }

  private findItems(): HTMLElement[] {
    const el = this.viewport.nativeElement;
    let list: Element = el;
    while (list.children.length === 1 && getComputedStyle(list.children[0]).scrollSnapAlign === 'none') {
      list = list.children[0];
    }
    if (list !== el && !getComputedStyle(list).display.includes('flex')) return [];
    return Array.from(list.children).filter((c): c is HTMLElement => c instanceof HTMLElement);
  }

  private loops(): boolean {
    const el = this.viewport.nativeElement;
    return this.items.length > 1 && el.scrollWidth > el.clientWidth + 1;
  }

  // The items as they stand now, left to right
  private ordered(): HTMLElement[] {
    return [...this.items.slice(this.shift), ...this.items.slice(0, this.shift)];
  }

  // How many items are wholly out of sight on each side
  private hidden(): { left: number; right: number } {
    const view = this.viewport.nativeElement.getBoundingClientRect();
    let left = 0;
    let right = 0;
    for (const item of this.items) {
      const box = item.getBoundingClientRect();
      if (box.right <= view.left + 1) left++;
      else if (box.left >= view.right - 1) right++;
    }
    return { left, right };
  }

  // 1: the first item goes to the back; -1: the last comes to the front. An item that stays
  // keeps its place on the screen: the scroll position follows it (also if the browser has
  // already re-snapped)
  private rotate(direction: 1 | -1) {
    const el = this.viewport.nativeElement;
    const row = this.ordered();
    const n = row.length;
    const anchor = direction === 1 ? row[1] : row[0];
    const before = anchor.getBoundingClientRect().left;
    this.shift = (this.shift + direction + n) % n;
    this.items.forEach((item, i) => (item.style.order = String((i - this.shift + n) % n)));
    el.scrollLeft += anchor.getBoundingClientRect().left - before;
  }

  // Snap: how far one item is from the next, so an arrow moves one item even when several are
  // in view (Discover's latest reviews)
  private itemStep(): number {
    const el = this.viewport.nativeElement;
    const [first, second] = this.ordered();
    if (!first || !second) return el.clientWidth;
    return second.getBoundingClientRect().left - first.getBoundingClientRect().left;
  }

  // Something inside that gets focus (e.g. a chip reached with Tab) is scrolled into sight,
  // clear of the faded edges. Sets scrollLeft, as centerOn does, so the page doesn't move.
  reveal(event: FocusEvent) {
    const el = this.viewport.nativeElement;
    const item = event.target as HTMLElement;
    if (item === el) return;
    const room = this.snap ? 0 : 32; // the faded edges' width
    const view = el.getBoundingClientRect();
    const box = item.getBoundingClientRect();
    if (box.left < view.left + room) {
      el.scrollLeft -= view.left + room - box.left;
    } else if (box.right > view.right - room) {
      el.scrollLeft += box.right - (view.right - room);
    }
  }

  // Centre an item in the strip. Sets scrollLeft directly rather than
  // scrollIntoView, which would also scroll the page.
  centerOn(selector: string) {
    const el = this.viewport.nativeElement;
    const item = el.querySelector<HTMLElement>(selector);
    if (item) {
      el.scrollLeft = item.offsetLeft - (el.clientWidth - item.offsetWidth) / 2;
    }
  }
}
