import { ChangeDetectionStrategy, Component, input } from '@angular/core';

// A round button that starts something new (Add friend on the Friends page): the page's
// own picture in a gold-edged circle, its name as a tooltip on hover and focus. Clicks
// reach the page as a click on the element: <app-add-button label="Add friend"
// icon="/assets/….svg" popup="dialog" (click)="…" />
@Component({
  selector: 'app-add-button',
  standalone: true,
  templateUrl: './add-button.component.html',
  styleUrls: ['./add-button.component.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
})
export class AddButtonComponent {
  readonly label = input.required<string>();
  readonly icon = input.required<string>();
  /** What the button opens, for screen readers (aria-haspopup), e.g. 'dialog' */
  readonly popup = input<string | null>(null);
}
