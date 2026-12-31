import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, effect, inject, input, untracked } from '@angular/core';
import { BookcasePageService, BookcaseTitle } from '../../../Services/bookcase-page.service';
import { PlankComponent } from '../plank/plank.component';

// The top shelf of a page's bookcase: the page's title and icon under a wooden arch, and
// beside it what is put in it. Put it first in app-bookcase.
//   low (92px): the title takes the space the content leaves; for the tabs, whose own arches
//     go on where the title's arch ends
//   tall (160px): a column stands after the title and the content gets an arch of its own;
//     for the library's genre cards
// On phones and tablets the topbar shows the title (it is the bookcase's top shelf there, see
// BookcasePageService), so only the content is left here, across the whole width; the h1 stays
// for screen readers.
//   <app-title-shelf heading="My bookshelf" icon="/assets/images/…">…tabs…</app-title-shelf>
@Component({
  selector: 'app-title-shelf',
  standalone: true,
  imports: [NgTemplateOutlet, PlankComponent],
  templateUrl: './title-shelf.component.html',
  styleUrls: ['./title-shelf.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.title-shelf--tall]': "size() === 'tall'" },
})
export class TitleShelfComponent {
  readonly heading = input.required<string>();
  readonly icon = input.required<string>(); // picture beside the title, 44px high
  readonly size = input<'low' | 'tall'>('low');
  /** none when the tool panel comes right under it */
  readonly plank = input<'normal' | 'none'>('normal');

  constructor() {
    const page = inject(BookcasePageService);
    let shown: BookcaseTitle | null = null;
    effect(() => {
      const title = { heading: this.heading(), icon: this.icon() };
      shown = title;
      untracked(() => page.title.set(title));
    });
    inject(DestroyRef).onDestroy(() => page.clear(shown));
  }
}
