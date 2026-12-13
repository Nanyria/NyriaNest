import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  input,
  output,
  signal,
  viewChildren,
} from '@angular/core';
import { halfStarsLabel, starIcons } from '../../../Helpers/ratings';

// Picking ½–5 stars with one click (#187). Each star has a left half (n-½) and a right half (n),
// so a rating is 1–10 half stars, as the API takes it. Hovering or focusing previews; a click,
// Enter or Space picks. One Tab stop: the arrow keys (and Home/End) move between the halves.
@Component({
  selector: 'app-star-rating',
  standalone: true,
  templateUrl: './star-rating.component.html',
  styleUrls: ['./star-rating.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StarRatingComponent {
  /** The rating now, in half stars; null = none yet */
  readonly value = input<number | null>(null);
  /** The group's accessible name, e.g. "Your rating" */
  readonly label = input('Your rating');
  /** While saving: clicks are ignored, so a double click can't post twice */
  readonly busy = input(false);
  /** A new rating was picked, in half stars (not sent when it's the same as now) */
  readonly rated = output<number>();

  readonly stars = [1, 2, 3, 4, 5];
  readonly halfStarsLabel = halfStarsLabel;
  readonly preview = signal<number | null>(null);

  private buttons = viewChildren<ElementRef<HTMLButtonElement>>('halfButton');

  readonly icons = computed(() => starIcons(this.preview() ?? this.value()));
  /** The half that Tab lands on: the rating now, or the first */
  readonly tabStop = computed(() => this.value() ?? 1);

  pick(halfStars: number): void {
    if (this.busy() || halfStars === this.value()) return;
    this.rated.emit(halfStars);
  }

  onKey(event: KeyboardEvent, halfStars: number): void {
    const target =
      event.key === 'ArrowRight' || event.key === 'ArrowUp' ? halfStars + 1
      : event.key === 'ArrowLeft' || event.key === 'ArrowDown' ? halfStars - 1
      : event.key === 'Home' ? 1
      : event.key === 'End' ? 10
      : null;
    if (target === null) return;
    event.preventDefault();
    this.buttons()[Math.min(10, Math.max(1, target)) - 1]?.nativeElement.focus();
  }
}
