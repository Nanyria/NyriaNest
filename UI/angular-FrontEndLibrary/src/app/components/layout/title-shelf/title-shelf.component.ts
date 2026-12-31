import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, input } from '@angular/core';

// The top shelf of a page's bookcase: the page's title and icon under a wooden arch, and
// beside it what is put in it. Put it first in app-bookcase.
//   low (92px): the title takes the space the content leaves; for the tabs, whose own arches
//     go on where the title's arch ends
//   tall (160px): a column stands after the title and the content gets an arch of its own;
//     for the library's genre cards
//   <app-title-shelf heading="My bookshelf" icon="/assets/images/…">…tabs…</app-title-shelf>
@Component({
  selector: 'app-title-shelf',
  standalone: true,
  imports: [NgTemplateOutlet],
  templateUrl: './title-shelf.component.html',
  styleUrls: ['./title-shelf.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.title-shelf--tall]': "size() === 'tall'" },
})
export class TitleShelfComponent {
  readonly heading = input.required<string>();
  readonly icon = input.required<string>(); // picture beside the title, 44px high
  readonly size = input<'low' | 'tall'>('low');
}
