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

// An area that scrolls up and down without a scrollbar: the edge with more beyond it
// fades out and gets a gold-framed diamond arrow (as the sideways app-scroll-strip). Wheel, touch,
// keyboard and tabbing scroll it as usual; the arrows are only a help for the mouse.
// Give the host a height limit (e.g. flex: 0 1 auto; min-height: 0 in a flex column).
@Component({
  selector: 'app-scroll-area',
  standalone: true,
  templateUrl: './scroll-area.component.html',
  styleUrls: ['./scroll-area.component.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
})
export class ScrollAreaComponent implements AfterViewInit, OnDestroy {
  @Input() label = ''; // accessible name of the scroll area
  @ViewChild('viewport', { static: true }) viewport!: ElementRef<HTMLElement>;
  @ViewChild('content', { static: true }) content!: ElementRef<HTMLElement>;
  canScrollUp = false;
  canScrollDown = false;

  private resizeObserver?: ResizeObserver;
  private mutationObserver?: MutationObserver;

  constructor(private cdr: ChangeDetectorRef) {}

  ngAfterViewInit() {
    // The area resizes with the window, and its content when a section folds out
    // (the details' open attribute), so watch both instead of measuring once
    this.resizeObserver = new ResizeObserver(() => this.updateArrows());
    this.resizeObserver.observe(this.viewport.nativeElement);
    this.resizeObserver.observe(this.content.nativeElement);
    this.mutationObserver = new MutationObserver(() => this.updateArrows());
    this.mutationObserver.observe(this.content.nativeElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['open'],
    });
  }

  ngOnDestroy() {
    this.resizeObserver?.disconnect();
    this.mutationObserver?.disconnect();
  }

  updateArrows() {
    const el = this.viewport.nativeElement;
    const up = el.scrollTop > 1;
    const down = el.scrollTop + el.clientHeight < el.scrollHeight - 1;
    if (up !== this.canScrollUp || down !== this.canScrollDown) {
      this.canScrollUp = up;
      this.canScrollDown = down;
      this.cdr.detectChanges();
    }
  }

  scroll(direction: 1 | -1) {
    const el = this.viewport.nativeElement;
    el.scrollBy({ top: direction * el.clientHeight * 0.8, behavior: 'smooth' });
  }

  // Bring an item of the content into the middle (its top, if it's taller than the area), as
  // the scroll strip's centerOn. Scrolls only the area, not the page, unlike scrollIntoView.
  centerOn(item: HTMLElement) {
    const el = this.viewport.nativeElement;
    const top = item.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop;
    el.scrollTo({ top: top - Math.max(0, (el.clientHeight - item.offsetHeight) / 2), behavior: 'smooth' });
  }
}
