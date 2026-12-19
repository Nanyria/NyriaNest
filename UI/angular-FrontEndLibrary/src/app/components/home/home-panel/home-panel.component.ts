import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { PanelKind } from '../../../Helpers/panel-state';

let nextId = 0;

// One panel of the Home page (#64): a titled card that loads on its own. While loading,
// after an error (with Try again) and when empty it shows one line, and it keeps its
// minimum height (--home-panel-min, set by the page) so the page doesn't jump.
// Slots: [panelAction] the link on the right of the title ("Reading list →"),
// [panelBadge] after the title (To do's count), [panelEmpty] under the empty line
// (a link), and the content itself, shown when the state is ready.
@Component({
  selector: 'app-home-panel',
  standalone: true,
  templateUrl: './home-panel.component.html',
  styleUrls: ['./home-panel.component.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
})
export class HomePanelComponent {
  readonly heading = input.required<string>();
  /** A Bootstrap Icons class before the title, e.g. bi-book */
  readonly icon = input<string>();
  readonly state = input.required<PanelKind>();
  readonly loadingText = input('Loading…');
  readonly errorText = input("Couldn't load this.");
  readonly emptyText = input('Nothing here yet.');
  /** Its content is cut at the panel's height instead of growing it (the page sets the height) */
  readonly clip = input(false);

  /** Try again after an error */
  readonly retry = output<void>();

  readonly headingId = `home-panel-${nextId++}`;
}
