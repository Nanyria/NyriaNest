import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { PlankComponent } from '../plank/plank.component';

/** What a shelf ends in on one side: an outer post of the bookcase, or an nn-shelf-divider */
export type ShelfSide = 'post' | 'divider';

// One shelf in an app-bookcase: the back wall, the floor and side walls that give it depth,
// and the plank under it. Any content goes in it; what stands on the shelf (books, scrolls)
// should reach a little down over the floor (--shelf-floor high), or it looks like it floats.
//   <app-shelf>…</app-shelf>
//   Labels on the front of the plank:  <div shelfFront>…</div>
//   Two shelves side by side:
//   <app-shelf>
//     <div class="nn-shelf-row">
//       <app-shelf right="divider" plank="none">…</app-shelf>
//       <span class="nn-shelf-divider" aria-hidden="true"></span>
//       <app-shelf left="divider" plank="none">…</app-shelf>
//     </div>
//   </app-shelf>   (the outer shelf gives them the plank they share)
@Component({
  selector: 'app-shelf',
  standalone: true,
  imports: [PlankComponent],
  templateUrl: './shelf.component.html',
  styleUrls: ['./shelf.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[class.shelf--thick]': "plank() === 'thick'",
    '[class.shelf--left-divider]': "left() === 'divider'",
    '[class.shelf--right-divider]': "right() === 'divider'",
  },
})
export class ShelfComponent {
  readonly left = input<ShelfSide>('post');
  readonly right = input<ShelfSide>('post');
  /** normal 18px, thick 26px on desktop (with labels on it, or last in the bookcase), both lower on small screens; none when
   *  something else is under the shelf, like the tool panel or a shared plank */
  readonly plank = input<'normal' | 'thick' | 'none'>('normal');
}
