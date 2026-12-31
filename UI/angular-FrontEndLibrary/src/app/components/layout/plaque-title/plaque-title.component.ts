import { ChangeDetectionStrategy, Component, input } from '@angular/core';

// A panel's title on a plaque centred on its top border: the gold frame with a green inside
// (gold-frame-green-light.svg), the title in gold. The plaque has one height and fits the
// title: the leafy ends keep their shape and only the plain middle grows. Put it first in a
// framed panel with nn-panel--plaqued (theme.css), which makes room for it.
//   <section class="nn-panel nn-panel--framed nn-panel--plaqued" aria-labelledby="genres-title">
//     <app-plaque-title titleId="genres-title">Genres</app-plaque-title> …
@Component({
  selector: 'app-plaque-title',
  standalone: true,
  templateUrl: './plaque-title.component.html',
  styleUrls: ['./plaque-title.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PlaqueTitleComponent {
  readonly titleId = input<string>(); // the heading's id, for the panel's aria-labelledby
}
