import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { filter, map } from 'rxjs';
import { BookcaseComponent } from '../../layout/bookcase/bookcase.component';
import { ShelfTab, ShelfTabsComponent } from '../../layout/shelf-tabs/shelf-tabs.component';
import { TitleShelfComponent } from '../../layout/title-shelf/title-shelf.component';

// Discover's pages, as the arched tabs in its title shelf: first Discover's front page (current
// only there, not on the pages under it). Reader favorites gets its page later; until then it
// shows, but isn't a link.
const DISCOVER_TABS: ShelfTab[] = [
  { label: 'Discover', picture: '/assets/images/web-icons-1/compass-star-small.webp', route: '/discover', exact: true },
  { label: 'New arrivals', picture: '/assets/images/web-icons-1/icon-hourglass.png', route: '/discover/new-arrivals' },
  { label: 'Reader favorites', picture: '/assets/images/web-icons-1/star-4-point.png', route: '/discover/favorites', soon: true },
  { label: 'Reviews', picture: '/assets/images/web-icons-1/icon-quill.png', route: '/discover/reviews' },
];

const DISCOVER = { heading: 'Discover', icon: '/assets/images/nav-bar/art/compass.webp' };

// Discover (/discover), the first part of the app in the wooden bookcase: the frame around its
// pages, as My bookshelf is around its own. The title shelf and its arched tabs stay; the
// current page shows under them (the router outlet). The title is the current tab's name and
// picture, or "Discover" on the front page (DiscoverOverviewComponent).
@Component({
  selector: 'app-discover-page',
  standalone: true,
  imports: [BookcaseComponent, RouterOutlet, ShelfTabsComponent, TitleShelfComponent],
  templateUrl: './discover-page.component.html',
  styleUrls: ['./discover-page.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DiscoverPageComponent {
  private router = inject(Router);

  readonly tabs = DISCOVER_TABS;

  private readonly path = toSignal(
    this.router.events.pipe(
      filter((e) => e instanceof NavigationEnd),
      map(() => this.router.url.split(/[?#]/)[0]),
    ),
    { initialValue: this.router.url.split(/[?#]/)[0] },
  );

  /** The current tab's name and picture, or Discover's own */
  readonly title = computed(() => {
    const tab = this.tabs.find((t) => t.route === this.path() && t.route !== '/discover');
    return tab ? { heading: tab.label, icon: tab.picture } : DISCOVER;
  });
}
