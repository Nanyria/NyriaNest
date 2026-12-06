import { Component, ChangeDetectionStrategy, computed, inject } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterOutlet } from '@angular/router';
import { filter, map } from 'rxjs/operators';
import { PageTab, PageTabsComponent } from '../../layout/page-tabs/page-tabs.component';
import { MyBooksCountsService } from '../../../Services/my-books-counts.service';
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
//
// The tab counts show what's going on right now: returns to confirm, current loans,
// open requests. They're fetched again on each page switch, so a change made elsewhere
// (e.g. a request in the Library) shows up; pages that change them also call refresh().
@Component({
  selector: 'app-user-page',
  standalone: true,
  templateUrl: './user-page.component.html',
  styleUrls: ['./user-page.component.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [RouterLink, RouterOutlet, PageTabsComponent],
})
export class UserPageComponent {
  private router = inject(Router);
  private counts = inject(MyBooksCountsService);

  // The same pages and names as the topbar's My books menu (MY_BOOKS_NAV in nav-items.ts)
  readonly tabs = computed((): PageTab[] => {
    const c = this.counts;
    const extra: Record<string, Partial<PageTab>> = {
      // What waits for my answer is amber: returns to confirm; friends' requests on
      // Requests (#153), else my own requests, plain
      '/my/owned-books': { count: c.toAnswer(), waiting: true },
      '/my/loans': { count: c.loans() },
      '/my/requests': { count: c.requests(), waiting: c.requestsToAnswer() },
    };
    return MY_BOOKS_NAV.items.map((item) => ({ label: item.label, icon: item.icon, route: item.route!, ...extra[item.route!] }));
  });

  constructor() {
    this.counts.refresh();
    this.router.events
      .pipe(filter((e) => e instanceof NavigationEnd), takeUntilDestroyed())
      .subscribe(() => this.counts.refresh());
  }

  readonly currentPage = toSignal(
    this.router.events.pipe(
      filter((e) => e instanceof NavigationEnd),
      map(() => pageName(this.router.url)),
    ),
    { initialValue: pageName(this.router.url) },
  );
}
