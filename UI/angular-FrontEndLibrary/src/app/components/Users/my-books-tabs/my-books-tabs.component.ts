import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive } from '@angular/router';
import { filter } from 'rxjs/operators';
import { MyBooksCountsService } from '../../../Services/my-books-counts.service';
import { MY_BOOKS_NAV } from '../../layout/nav-items';

// The tab row that ties the four My books pages together (#85 10b). It sits in the
// section's frame (UserPageComponent), so it's built once and stays put.
// The counts show what's going on right now: current loans and open requests.
// They're fetched again on each page switch, so a change made elsewhere (e.g. a
// request in the Library) shows up; pages that change them also call refresh().
@Component({
  selector: 'app-my-books-tabs',
  standalone: true,
  templateUrl: './my-books-tabs.component.html',
  styleUrls: ['./my-books-tabs.component.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [RouterLink, RouterLinkActive],
})
export class MyBooksTabsComponent implements OnInit {
  readonly counts = inject(MyBooksCountsService);
  private router = inject(Router);
  private destroyRef = inject(DestroyRef);

  readonly pages = MY_BOOKS_NAV.items;

  /** The count on a tab: things to answer, current loans, open requests; null for the others (no badge) */
  countFor(route: string | undefined): number | null {
    if (route === '/my/owned-books') return this.counts.toAnswer();
    if (route === '/my/loans') return this.counts.loans();
    if (route === '/my/requests') return this.counts.requests();
    return null;
  }

  ngOnInit() {
    this.counts.refresh();
    this.router.events
      .pipe(filter((e) => e instanceof NavigationEnd), takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.counts.refresh());
  }
}
