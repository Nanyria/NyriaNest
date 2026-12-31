import { ChangeDetectionStrategy, Component } from '@angular/core';

// The wooden bookcase a page stands in: the two outer posts, the curved braces up to the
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
  templateUrl: './bookcase.component.html',
  styleUrls: ['./bookcase.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BookcaseComponent {}
