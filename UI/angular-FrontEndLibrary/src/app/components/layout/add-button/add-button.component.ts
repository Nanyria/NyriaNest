import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';

// A round button that starts something new (Add friend on the Friends page): the page's
// own picture in a gold-edged circle, its name as a tooltip on hover and focus. Clicks
// reach the page as a click on the element: <app-add-button label="Add friend"
// icon="/assets/….svg" popup="dialog" (click)="…" />
// With link it is a link to a page instead, same look (Add book on Owned books, #208):
// <app-add-button label="Add book" icon="/assets/….svg" link="/my/owned-books/add" />
// With frame, the framed look of nn-stats--framed (Friends, #214): a bigger round button,
// the frame picture over green.
@Component({
  selector: 'app-add-button',
  standalone: true,
  templateUrl: './add-button.component.html',
  styleUrls: ['./add-button.component.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [RouterLink],
})
export class AddButtonComponent {
  /** A round frame picture around the icon: the framed look (see above) */
  readonly frame = input<string | null>(null);
  /** The frame for the CSS (--add-btn-frame), drawn over the green */
  readonly frameUrl = computed(() => {
    const frame = this.frame();
    return frame ? `url("${frame}")` : null;
  });
  readonly label = input.required<string>();
  readonly icon = input.required<string>();
  /** What the button opens, for screen readers (aria-haspopup), e.g. 'dialog' */
  readonly popup = input<string | null>(null);
  /** A page to go to: then it is a link (<a>), not a button */
  readonly link = input<string | null>(null);
}
