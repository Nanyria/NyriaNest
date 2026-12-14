import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { outOfFiveLabel, starIcons } from '../../../Helpers/ratings';

// A rating shown as five stars, read-only (#188); picking stars is app-star-rating.
// Read out as "4½ of 5 stars". Nothing at all when there's no rating (old reviews).
@Component({
  selector: 'app-stars',
  standalone: true,
  template: `
    @if (rating() !== null) {
      <span class="stars" role="img" [attr.aria-label]="label()">
        @for (icon of icons(); track $index) {
          <i class="bi" [class]="icon" aria-hidden="true"></i>
        }
      </span>
    }
  `,
  styles: [
    `
      .stars {
        color: var(--nn-gold);
        white-space: nowrap;
      }
    `,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StarsComponent {
  /** Half stars, 1–10; null shows nothing */
  readonly rating = input.required<number | null>();

  readonly icons = computed(() => starIcons(this.rating()));
  readonly label = computed(() => {
    const rating = this.rating();
    return rating === null ? '' : outOfFiveLabel(rating);
  });
}
