import { Component, ChangeDetectionStrategy, computed, inject } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterOutlet } from '@angular/router';
import { filter, map } from 'rxjs/operators';
import { PageTab, PageTabsComponent } from '../../layout/page-tabs/page-tabs.component';
import { AddButtonComponent } from '../../layout/add-button/add-button.component';
import { MyBooksCountsService } from '../../../Services/my-books-counts.service';
import { MY_BOOKS_NAV } from '../../layout/nav-items';
import { SHELF_FORMAT_LABELS } from '../../../Helpers/owned-books';

// The page's name from the URL, as the tabs and the topbar's menu name it, and on Owned
// books the format picked with its counters (#87, ?format=): "Physical books" or "E-books",
// else "All books" (#214), is then the title, one step after "Owned books" in the breadcrumb
interface PageName {
  page: string | null;
  route: string | null;
  format: string | null;
}

function pageName(router: Router): PageName {
  const url = router.url;
  const item = MY_BOOKS_NAV.items.find((i) => i.route && url.split(/[?#]/)[0].startsWith(i.route));
  const format = router.parseUrl(url).queryParamMap.get('format');
  // On Owned books always a card's name (#214): the format picked, else All books
  const formatLabel =
    item?.route === '/my/owned-books'
      ? format === 'physical' || format === 'ebook' ? SHELF_FORMAT_LABELS[format] : 'All books'
      : null;
  return { page: item?.label ?? null, route: item?.route ?? null, format: formatLabel };
}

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
  imports: [RouterLink, RouterOutlet, PageTabsComponent, AddButtonComponent],
})
export class UserPageComponent {
  private router = inject(Router);
  private counts = inject(MyBooksCountsService);

  // The same pages and names as the topbar's My books menu (MY_BOOKS_NAV in nav-items.ts)
  readonly tabs = computed((): PageTab[] => {
    const c = this.counts;
    const extra: Record<string, Partial<PageTab>> = {
      // What waits for my answer is amber: returns to confirm; friends' requests on
      // Requests (#153), else my own requests, plain. While friends' requests wait, the
      // Requests envelope is open (#208)
      '/my/owned-books': { count: c.toAnswer(), waiting: true },
      '/my/loans': { count: c.loans() },
      '/my/requests': {
        count: c.requests(),
        waiting: c.requestsToAnswer(),
        ...(c.requestsToAnswer() ? { icon: 'nn-icon-requests-open' } : {}),
      },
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
      map(() => pageName(this.router)),
    ),
    { initialValue: pageName(this.router) },
  );
}
