import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { RouterLink } from '@angular/router';
import { GenreCard } from '../../../Helpers/genre-styles/genre-cards';
import { GenreEnums } from '../../../Helpers/Enums/enum';

// An illustrated genre card: the genre's picture (or icon) in a thin gold ring, its name
// under it and a small gold ornament under that.
// On the Library it's a button that filters the page (picked); given queryParams it's a link
// into the Library instead (Home, #64). The host takes no room of its own, so the card is
// the strip's or grid's item.
@Component({
  selector: 'app-genre-card',
  standalone: true,
  imports: [RouterLink, NgTemplateOutlet],
  templateUrl: './genre-card.component.html',
  styleUrls: ['./genre-card.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GenreCardComponent {
  readonly card = input.required<GenreCard>();
  /** The Library's current genre: pressed */
  readonly active = input(false);
  /** A link to /library with these query params instead of a button */
  readonly queryParams = input<Record<string, string | number | null> | null>(null);

  readonly picked = output<GenreEnums>();
}
