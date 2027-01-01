import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component } from '@angular/core';

// The wooden bookcase a page stands in: the two outer posts, the carved braces under the
// navbar and the bottom corners. Everything inside is shelves (app-title-shelf, app-shelf),
// stacked from the top; give the last one plank="thick", so the bookcase ends in a plank
// the corners fit on.
//   <app-bookcase>
//     <app-title-shelf heading="Friends" icon="…">…</app-title-shelf>
//     <app-shelf>…</app-shelf>
//     <app-shelf plank="thick">…</app-shelf>
//   </app-bookcase>
@Component({
  selector: 'app-bookcase',
  standalone: true,
  imports: [NgTemplateOutlet],
  templateUrl: './bookcase.component.html',
  styleUrls: ['./bookcase.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BookcaseComponent {
  /** The carved edge of the braces: see-through lines on top of each other, so the grain shows */
  readonly carving = [
    { width: 22.9, color: 'rgba(14, 5, 1, 0.6)' },
    { width: 20, color: 'rgba(178, 116, 62, 0.75)' },
    { width: 18.3, color: 'rgba(52, 24, 8, 0.55)' },
    { width: 15.3, color: 'rgba(130, 74, 32, 0.45)' },
    { width: 12.3, color: 'rgba(214, 158, 98, 0.8)' },
    { width: 10.7, color: 'rgba(104, 54, 22, 0.7)' },
    { width: 6.8, color: 'rgba(60, 27, 9, 0.6)' },
    { width: 2.2, color: 'rgba(24, 9, 3, 0.9)' },
  ];
}
