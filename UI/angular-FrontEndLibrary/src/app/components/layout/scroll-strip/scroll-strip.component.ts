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
// where more content is hidden. Used for the genre cards and the book shelves.
// snap: one item at a time (the user page's reviews, #188); each arrow moves one whole
// item, and the edges don't fade. Its items are full width with scroll-snap-align: start.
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

  constructor(private cdr: ChangeDetectorRef) {}

  ngAfterViewInit() {
    // The content arrives later (books load async) and the strip resizes with
    // the window, so watch both instead of measuring once
    const el = this.viewport.nativeElement;
    this.resizeObserver = new ResizeObserver(() => this.updateArrows());
    this.resizeObserver.observe(el);
    this.mutationObserver = new MutationObserver(() => this.updateArrows());
    this.mutationObserver.observe(el, { childList: true, subtree: true });
  }

  ngOnDestroy() {
    this.resizeObserver?.disconnect();
    this.mutationObserver?.disconnect();
  }

  updateArrows() {
    const el = this.viewport.nativeElement;
    const left = el.scrollLeft > 1;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
    if (left !== this.canScrollLeft || right !== this.canScrollRight) {
      this.canScrollLeft = left;
      this.canScrollRight = right;
      this.cdr.detectChanges();
    }
  }

  scroll(direction: 1 | -1) {
    const el = this.viewport.nativeElement;
    el.scrollBy({ left: direction * el.clientWidth * (this.snap ? 1 : 0.8), behavior: 'smooth' });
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
