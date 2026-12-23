import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Input,
  OnDestroy,
  ViewChild,
} from '@angular/core';
import { ScrollStripComponent } from '../scroll-strip/scroll-strip.component';

// A row of framed counter cards (#214) in a scroll strip, with a gold ornament at each end:
// side-decoration.svg with the book medallion (side-decor-image.webp) at its outer end, the
// right one mirrored. The cards are centred; the ornaments fill the space beside them, up to
// a maximum, and are hidden when there's too little room. Their sizes are set in the
// component's CSS. Used on Owned books, Friends, Reading list and Loans.
//   <app-framed-row><ul class="nn-stats nn-stats--framed">…</ul></app-framed-row>
@Component({
  selector: 'app-framed-row',
  standalone: true,
  imports: [ScrollStripComponent],
  templateUrl: './framed-row.component.html',
  styleUrls: ['./framed-row.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FramedRowComponent implements AfterViewInit, OnDestroy {
  @Input() label = ''; // accessible name of the scroll area, passed to the strip
  @ViewChild(ScrollStripComponent, { static: true }) strip!: ScrollStripComponent;

  private resizeObserver?: ResizeObserver;
  private mutationObserver?: MutationObserver;

  constructor(private host: ElementRef<HTMLElement>) {}

  ngAfterViewInit() {
    // The ornaments take the space the cards leave and reach from the cards' bottom edge to
    // their top, so the CSS needs the cards' size and place. They change as the counts
    // arrive, so watch the cards rather than measuring once.
    const viewport = this.strip.viewport.nativeElement;
    this.resizeObserver = new ResizeObserver(() => this.measure());
    this.mutationObserver = new MutationObserver(() => this.observeCards());
    this.mutationObserver.observe(viewport, { childList: true });
    this.observeCards();
  }

  ngOnDestroy() {
    this.resizeObserver?.disconnect();
    this.mutationObserver?.disconnect();
  }

  private observeCards() {
    this.resizeObserver?.disconnect();
    const cards = this.strip.viewport.nativeElement.firstElementChild;
    if (cards) {
      this.resizeObserver?.observe(cards);
    }
    this.measure();
  }

  private measure() {
    const host = this.host.nativeElement;
    const cards = this.strip.viewport.nativeElement.firstElementChild as HTMLElement | null;
    if (!cards) {
      host.style.setProperty('--framed-row-cards', '100%'); // no room: no ornaments
      return;
    }
    const bottom = host.getBoundingClientRect().bottom - cards.getBoundingClientRect().bottom;
    host.style.setProperty('--framed-row-cards', `${cards.offsetWidth}px`);
    host.style.setProperty('--framed-row-cards-height', `${cards.offsetHeight}px`);
    host.style.setProperty('--framed-row-cards-bottom', `${bottom}px`);
  }
}
