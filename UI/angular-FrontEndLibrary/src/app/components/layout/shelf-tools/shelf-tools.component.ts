import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, TemplateRef, ViewChild, computed, input, output, signal } from '@angular/core';
import { InlayIconComponent } from '../inlay-icon/inlay-icon.component';
import { PlaqueTitleComponent } from '../plaque-title/plaque-title.component';
import { TipDirective } from '../tip/tip.directive';

export type ShelfView = 'grid' | 'list';

// The wooden panel under a bookcase page's title shelf (Discover's Recently added): its
// name on the Library's plaque (app-plaque-title) in the middle of the whole panel, and an
// optional switch between grid and list. What goes in it is the page's, usually the filter
// bar, which then takes on the panel's look by itself and puts its two halves either side
// of the plaque:
//   <app-shelf-tools heading="Recently added" view="grid" (viewChange)="…">
//     <app-filter-bar … />
//   </app-shelf-tools>
@Component({
  selector: 'app-shelf-tools',
  standalone: true,
  templateUrl: './shelf-tools.component.html',
  styleUrls: ['./shelf-tools.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgTemplateOutlet, PlaqueTitleComponent, InlayIconComponent, TipDirective],
})
export class ShelfToolsComponent {
  /** The panel's name, on the plaque (the page's h1 is in the title shelf) */
  readonly heading = input('');
  /** How the books are shown; without it there's no switch */
  readonly view = input<ShelfView | null>(null);
  /** The switch is shown but does nothing yet (e.g. while there's no list view) */
  readonly viewDisabled = input(false);
  readonly viewChange = output<ShelfView>();

  /** Set by an app-filter-bar inside, which shows the switch at the end of its own row */
  readonly barInside = signal(false);
  @ViewChild('viewSwitch', { static: true }) viewSwitch!: TemplateRef<unknown>;

  /** The switch shows the view it switches to */
  readonly otherView = computed<ShelfView>(() => (this.view() === 'list' ? 'grid' : 'list'));
  readonly switchLabel = computed(() => (this.otherView() === 'list' ? 'Show as list' : 'Show as grid'));

  switchView() {
    if (this.view() === null || this.viewDisabled()) return;
    this.viewChange.emit(this.otherView());
  }
}
