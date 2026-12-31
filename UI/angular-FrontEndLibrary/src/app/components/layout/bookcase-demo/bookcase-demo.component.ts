import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { BookcaseComponent } from '../bookcase/bookcase.component';
import { ShelfComponent } from '../shelf/shelf.component';
import { TitleShelfComponent } from '../title-shelf/title-shelf.component';

// Only for checking the bookcase parts before the pages use them: /dev/bookcase.
// Delete this folder and its route when Library uses the bookcase.
@Component({
  selector: 'app-bookcase-demo',
  standalone: true,
  imports: [BookcaseComponent, ShelfComponent, TitleShelfComponent],
  templateUrl: './bookcase-demo.component.html',
  styleUrls: ['./bookcase-demo.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BookcaseDemoComponent {
  readonly woods = [
    { name: 'As designed', filter: 'brightness(1)' },
    { name: 'Lighter', filter: 'brightness(1.42) saturate(.82)' },
    { name: 'Dark', filter: 'brightness(.72) saturate(.7)' },
    { name: 'Reddish', filter: 'hue-rotate(-12deg) saturate(1.25) brightness(.95)' },
  ];
  readonly page = signal<'Library' | 'My bookshelf'>('Library');
  readonly wood = signal(this.woods[0]);
  readonly books = ['Emma', 'Dracula', 'Heidi', 'Lilith', 'Walden', 'Jane Eyre', 'Moby Dick', 'Phantastes'];
}
