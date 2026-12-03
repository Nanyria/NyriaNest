import { ChangeDetectionStrategy, Component, input } from '@angular/core';

// One fold-out section of the Filter card (app-filter-card): the label, and on the right
// what's chosen ("Any genre", or the choice in green), so a closed section never hides
// a filter; the options are the page's own (chips in an app-scroll-strip, or radio
// buttons in nn-filter-panel__choices--grid). It sits on a <details>:
// <details app-filter-section label="Genre" [choice]="…" [isSet]="…" [startOpen]="…">
// startOpen is read when the card opens; after that the reader folds it, so set it from
// something that doesn't change while the card is open (not from the choice itself).
@Component({
  selector: 'details[app-filter-section]',
  standalone: true,
  template: `
    <summary>
      <span class="nn-filter-panel__label">{{ label() }}</span>
      <span class="nn-filter-panel__value" [class.is-set]="isSet()">{{ choice() }}</span>
    </summary>
    <ng-content></ng-content>
  `,
  changeDetection: ChangeDetectionStrategy.Eager,
  host: {
    class: 'nn-filter-panel__section',
    '[open]': 'startOpen()',
  },
})
export class FilterSectionComponent {
  readonly label = input.required<string>();
  /** What's chosen, or the "Any …" words */
  readonly choice = input.required<string>();
  /** A choice other than "Any …" is on: the choice shows in green */
  readonly isSet = input(false);
  readonly startOpen = input(false);
}
