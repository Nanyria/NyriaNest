import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { Params, RouterLink } from '@angular/router';
import { addedLabel } from '../../../Helpers/library';
import { PanelKind } from '../../../Helpers/panel-state';
import { starIcons, workRatingLabel } from '../../../Helpers/ratings';
import { ILoggedInUser, LibraryBook } from '../../../Models/interfaces';
import { ScrollStripComponent } from '../../layout/scroll-strip/scroll-strip.component';
import { ShelfComponent } from '../../layout/shelf/shelf.component';
import { ShelfBookComponent } from '../shelf-book/shelf-book.component';

let nextId = 0;

// A shelf of books in the bookcase (Discover's Recently added and Top rated): its name on
// a green sign hanging from the plank above, "All ›" on one at the right, and the books in a
// row that scrolls sideways. Under each book, on the front of the thick plank, a paper label:
// when it came to the library, or its rating. Loading, an error with Try again, or an empty
// line stand on the shelf in the books' place.
// Without a heading there are no signs (one of several shelves on a page). perShelf: that
// many places across the shelf, the books in them from the left, instead of a row that scrolls.
//   <app-book-shelf heading="Recently added" allLabel="All recently added books" [allParams]="…"
//     [state]="…" [books]="…" [user]="…" (opened)="…" (readListToggled)="…" (retry)="…" />
@Component({
  selector: 'app-book-shelf',
  standalone: true,
  imports: [NgTemplateOutlet, RouterLink, ScrollStripComponent, ShelfComponent, ShelfBookComponent],
  templateUrl: './book-shelf.component.html',
  styleUrls: ['./book-shelf.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BookShelfComponent {
  /** The sign's text; none without it */
  readonly heading = input('');
  /** What the labels show: when the book came to the library, or its stars */
  readonly tag = input<'added' | 'rating'>('added');
  readonly books = input<LibraryBook[]>([]);
  readonly user = input<ILoggedInUser | null>(null);
  readonly state = input.required<PanelKind>();
  /** Where "All ›" goes, and its name for screen readers, e.g. "All recently added books" */
  readonly allRoute = input('/library');
  readonly allParams = input<Params>({});
  readonly allLabel = input('');
  /** Places across the shelf, instead of a row that scrolls */
  readonly perShelf = input<number | null>(null);
  readonly loadingText = input('Loading books…');
  readonly errorText = input("Couldn't load the books.");
  readonly emptyText = input('No books here yet.');

  readonly opened = output<LibraryBook>();
  readonly readListToggled = output<LibraryBook>();
  readonly retry = output<void>();

  readonly headingId = `book-shelf-${nextId++}`;
  readonly addedLabel = addedLabel;
  readonly starIcons = starIcons;
  readonly ratingLabel = (b: LibraryBook) => workRatingLabel(b.ratingCount, b.averageRating);
}
