import { ChangeDetectionStrategy, Component, input, signal } from '@angular/core';

let nextId = 0;

// A framed panel whose title row folds it open and shut, closed from the start (#168).
// The title is a button inside the h2, so the heading stays in the page outline.
// count: shown after the title as "(3)"; leave it null while it isn't known yet.
// <app-fold-panel heading="Friends" icon="people" [count]="friends().length">…</app-fold-panel>
@Component({
  selector: 'app-fold-panel',
  standalone: true,
  templateUrl: './fold-panel.component.html',
  styleUrls: ['./fold-panel.component.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
})
export class FoldPanelComponent {
  readonly heading = input.required<string>();
  readonly icon = input.required<string>(); // Bootstrap icon name without "bi-"
  readonly count = input<number | null>(null);

  readonly open = signal(false);

  readonly bodyId = `nn-fold-${++nextId}`;

  toggle() {
    this.open.update((o) => !o);
  }
}
