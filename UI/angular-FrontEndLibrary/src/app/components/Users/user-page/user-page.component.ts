import { Component, ChangeDetectionStrategy, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterOutlet } from '@angular/router';
import { filter, map } from 'rxjs/operators';
import { MyBooksTabsComponent } from '../my-books-tabs/my-books-tabs.component';
import { MY_BOOKS_NAV } from '../../layout/nav-items';

// The page's name from the URL, as the tabs and the topbar's menu name it
const pageName = (url: string) =>
  MY_BOOKS_NAV.items.find((item) => item.route && url.split(/[?#]/)[0].startsWith(item.route))?.label ?? null;

// The My books section: owned books, reading list, loans and requests. The frame
// puts the section's header (as on Library: picture, breadcrumb, title) above the card,
// with the tabs on the card's top edge (#85 10b); they don't move or reload when you switch page.
// As on Library, the title is the breadcrumb's last step: "Home / My books / Owned books"
// with the title "Owned books" (on phones the tabs are only icons, so the title says it).
// The topbar's My books menu (and the bottom bar on small screens) links here too.
@Component({
  selector: 'app-user-page',
  standalone: true,
  templateUrl: './user-page.component.html',
  styleUrls: ['./user-page.component.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [RouterLink, RouterOutlet, MyBooksTabsComponent],
})
export class UserPageComponent {
  private router = inject(Router);

  readonly currentPage = toSignal(
    this.router.events.pipe(
      filter((e) => e instanceof NavigationEnd),
      map(() => pageName(this.router.url)),
    ),
    { initialValue: pageName(this.router.url) },
  );
}
