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
export class BookcaseComponent {
  // The braces' layers of wood, drawn in this order on the same curve: each one thinner and
  // lighter, a few broken up (dash) so it looks like grain
  readonly wood: BraceLayer[] = [
    { width: 18, colour: '#1c0c05' },
    { width: 16.4, colour: '#34180a' },
    { width: 14.4, colour: '#4c240f' },
    { width: 13, colour: '#331606', dash: '70 9 34 5' },
    { width: 11.6, colour: '#55290f' },
    { width: 9.8, colour: '#371807', dash: '48 14 90 7' },
    { width: 8.6, colour: '#5e2f14' },
    { width: 6.6, colour: '#40200c', dash: '110 12 40 9' },
    { width: 5.6, colour: '#6b381a' },
    { width: 3.4, colour: '#875026' },
    { width: 1.6, colour: '#bd8450', dash: '160 6 60 4' },
  ];
}

interface BraceLayer {
  width: number; // px
  colour: string;
  dash?: string; // stroke-dasharray
}
