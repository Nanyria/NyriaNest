import { ChangeDetectionStrategy, Component, input } from '@angular/core';

let nextId = 0;

export type InlayIconName = 'sort' | 'list' | 'grid' | 'filter' | 'eye' | 'eye-off';

// A drawn icon that looks carved into wood and filled with gold, for the wooden buttons
// (nn-wood-btn). The shape is drawn four times over itself: a light edge just below the
// cut, the dark groove, the gold in it and a thin shine along the gold. Sized by
// --inlay-size (22px unless set).
@Component({
  selector: 'app-inlay-icon',
  standalone: true,
  templateUrl: './inlay-icon.component.html',
  styleUrls: ['./inlay-icon.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class InlayIconComponent {
  readonly name = input.required<InlayIconName>();

  readonly shapeId = `inlay-shape-${nextId++}`;
  readonly shapeHref = `#${this.shapeId}`;
}
