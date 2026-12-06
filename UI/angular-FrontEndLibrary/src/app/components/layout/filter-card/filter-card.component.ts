import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { ScrollAreaComponent } from '../scroll-area/scroll-area.component';

// The "Filter" card, written once for the Library, the My books pages and Manage books (#85 10i):
// the cards' gold frame, the heading with Reset and ×, the sections in between (the
// page's own, usually app-filter-section) scrolling with no scrollbar, and the button
// at the bottom. The heading and the button stay put. The look is the theme's
// nn-filter-panel. It sits on the page's own <aside>, so each page keeps its id,
// position and clicks: <aside app-filter-card id="…" class="where-it-sits" titleId="…"
// actionLabel="Show 3 books" (reset)="…" (closed)="…" (action)="…">sections</aside>
@Component({
  selector: 'aside[app-filter-card]',
  standalone: true,
  templateUrl: './filter-card.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [ScrollAreaComponent],
  host: {
    class: 'nn-filter-panel nn-panel--framed',
    role: 'dialog',
    '[attr.aria-labelledby]': 'titleId()',
  },
})
export class FilterCardComponent {
  /** The heading's id, which names the dialog; unique on the page */
  readonly titleId = input.required<string>();
  /** The bottom button: "Apply filters", "Show 3 books" */
  readonly actionLabel = input.required<string>();

  readonly reset = output<void>();
  readonly closed = output<void>();
  readonly action = output<void>();
}
