import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { BookcaseComponent } from '../bookcase/bookcase.component';
import { ShelfComponent } from '../shelf/shelf.component';
import { TitleShelfComponent } from '../title-shelf/title-shelf.component';
import { ShelfBookComponent } from '../../books/shelf-book/shelf-book.component';
import { ILoggedInUser, LibraryBook } from '../../../Models/interfaces';
import { ReadingStateEnum } from '../../../Helpers/Enums/enum';

// Sample books for app-shelf-book: no cover with long words, mine, a friend's, a real cover
const SAMPLE_BOOKS = [
  { bookId: '1', title: 'The Extraordinarily Long and Winding Chronicles of the Forgotten Lighthouse Keepers', author: 'Bartholomew Montgomery-Fitzwilliam', isMine: false, ownerName: null, ownerProfilePictureUrl: null, readingState: ReadingStateEnum.NotStarted },
  { bookId: '2', title: 'Emma', author: 'Jane Austen', isMine: true, ownerName: 'me', ownerProfilePictureUrl: null, readingState: ReadingStateEnum.NotStarted },
  { bookId: '3', title: 'Dracula', author: 'Bram Stoker', isMine: false, ownerName: 'alma.reads', ownerProfilePictureUrl: 'assets/images/profile-pictures/GreenDragon.png', readingState: ReadingStateEnum.NotStarted },
  { bookId: '4', title: 'A book with its own cover', author: 'Some Author', coverImagePath: 'assets/images/book-covers/RedBook.svg', isMine: false, ownerName: null, ownerProfilePictureUrl: null, readingState: ReadingStateEnum.NotStarted },
  { bookId: '5', title: 'Supercalifragilisticexpialidocious', author: 'A', isMine: false, ownerName: null, ownerProfilePictureUrl: null, readingState: ReadingStateEnum.NotStarted },
] as unknown as LibraryBook[];
// Dracula is on the sample reader's reading list, so its ribbon shows saved
const SAMPLE_USER = { readList: [{ bookId: '3' }] } as unknown as ILoggedInUser;

// Only for checking the bookcase parts before the pages use them: /dev/bookcase.
// Delete this folder and its route when Library uses the bookcase.
@Component({
  selector: 'app-bookcase-demo',
  standalone: true,
  imports: [BookcaseComponent, ShelfBookComponent, ShelfComponent, TitleShelfComponent],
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
  readonly sampleBooks = SAMPLE_BOOKS;
  readonly sampleUser = SAMPLE_USER;
  readonly books = ['Emma', 'Dracula', 'Heidi', 'Lilith', 'Walden', 'Jane Eyre', 'Moby Dick', 'Phantastes'];
}
