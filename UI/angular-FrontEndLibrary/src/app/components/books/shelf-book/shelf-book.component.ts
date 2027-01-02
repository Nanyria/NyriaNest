import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { ILoggedInUser, LibraryBook } from '../../../Models/interfaces';
import { DEFAULT_PROFILE_PICTURE } from '../../../Helpers/profile-pictures';
import { bookmarkIcon, bookmarkLabel, bookmarkTitle, isBookmarked, isKept } from '../../../Helpers/bookmark';
import { TipDirective } from '../../layout/tip/tip.directive';

// One book standing on a shelf in the bookcase: its cover, "Mine" or the owner's picture, and
// the reading list ribbon (the rules are in Helpers/bookmark.ts, as on the Library's cards).
// A book without a cover gets the plain brown one, with its title and author in gold.
// It fills the width the shelf gives it, at 2:3; the shelf decides how many fit.
//   <app-shelf-book [book]="book" [user]="user" (opened)="…" (readListToggled)="…" />
@Component({
  selector: 'app-shelf-book',
  standalone: true,
  imports: [TipDirective],
  templateUrl: './shelf-book.component.html',
  styleUrls: ['./shelf-book.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ShelfBookComponent {
  readonly book = input.required<LibraryBook>();
  readonly user = input<ILoggedInUser | null>(null);
  /** The book was pressed: open its popup */
  readonly opened = output<LibraryBook>();
  /** The ribbon was pressed on a book that can go on or off the reading list */
  readonly readListToggled = output<LibraryBook>();

  readonly plainCover = 'assets/images/book-covers/BrownBook.webp';
  readonly defaultPicture = DEFAULT_PROFILE_PICTURE;

  readonly hasCover = computed(() => !!this.book().coverImagePath);
  readonly saved = computed(() => isBookmarked(this.book(), this.user()));
  readonly kept = computed(() => isKept(this.book(), this.user()));
  readonly ribbonIcon = computed(() => bookmarkIcon(this.book(), this.user()));
  readonly ribbonTitle = computed(() => bookmarkTitle(this.book(), this.user()));
  readonly ribbonLabel = computed(() => bookmarkLabel(this.book(), this.user()));

  pressRibbon(): void {
    // #64: a book I'm reading or have read stays on the list; the popup's menu changes its state
    if (this.kept()) this.opened.emit(this.book());
    else this.readListToggled.emit(this.book());
  }
}
