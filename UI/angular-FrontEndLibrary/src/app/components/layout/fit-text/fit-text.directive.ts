import { Directive, ElementRef, OnDestroy, afterRenderEffect, inject, input } from '@angular/core';

// Keeps a line of text on one row by making it smaller (#64: Home's Currently reading titles).
// The element is one line (white-space: nowrap; overflow: hidden; text-overflow: ellipsis in
// its CSS); when the text is wider than the element, the font steps down until it fits, at
// least to fitTextMin of its CSS size; past that it ends in "…". Measured again when the text
// changes and when the element's width does.
//   <h3 class="…" [appFitText]="book.title">{{ book.title }}</h3>
@Directive({
  selector: '[appFitText]',
  standalone: true,
})
export class FitTextDirective implements OnDestroy {
  /** The text shown: measured again when it changes */
  readonly appFitText = input<string>('');
  /** The smallest size, as a share of the element's CSS size */
  readonly fitTextMin = input(0.7);

  private readonly el: HTMLElement = inject(ElementRef).nativeElement;
  private width = -1;
  private readonly observer = new ResizeObserver(([entry]) => {
    // Only a new width matters; the height changes with the font itself
    const width = Math.round(entry.contentRect.width);
    if (width === this.width) return;
    this.width = width;
    this.fit();
  });

  constructor() {
    this.observer.observe(this.el);
    afterRenderEffect(() => {
      this.appFitText();
      this.fit();
    });
  }

  ngOnDestroy(): void {
    this.observer.disconnect();
  }

  private fit(): void {
    const el = this.el;
    el.style.fontSize = '';
    const full = parseFloat(getComputedStyle(el).fontSize);
    const min = full * this.fitTextMin();
    let size = full;
    while (el.scrollWidth > el.clientWidth && size > min) {
      size = Math.max(min, size - 0.5);
      el.style.fontSize = `${size}px`;
    }
  }
}
