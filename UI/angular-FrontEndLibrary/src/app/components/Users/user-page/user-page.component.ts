import { Component, ChangeDetectionStrategy } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { MyBooksTabsComponent } from '../my-books-tabs/my-books-tabs.component';

// The My books section: owned books, reading list, loans and requests. The frame
// holds the section's header (picture, title, tabs) and the divider under it
// (#85 10b), so they don't move or reload when you switch page.
// The topbar's My books menu (and the bottom bar on small screens) links here too.
@Component({
  selector: 'app-user-page',
  standalone: true,
  templateUrl: './user-page.component.html',
  styleUrls: ['./user-page.component.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [RouterOutlet, MyBooksTabsComponent],
})
export class UserPageComponent {}
