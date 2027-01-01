import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink } from '@angular/router';
import { filter, map } from 'rxjs';
import { TipDirective } from '../tip/tip.directive';

/** One arched tab: a page of the section */
export interface ShelfTab {
  label: string;
  picture: string; // shown above the label, e.g. /assets/images/web-icons-1/icon-quill.png
  route: string;
  /** Still to come: drawn like the others, but not a link */
  soon?: boolean;
  /** Current only on its own address, not on the ones under it (a section's front page) */
  exact?: boolean;
}

// The arched wooden tabs in a bookcase page's title shelf: <app-title-shelf>'s content.
// Every tab is a route, so Back and links work. The current one is green; pressing it again
// goes back to the section's own page (back). The last tab's arch ends against the post.
//   <app-shelf-tabs label="Discover" back="/discover" [tabs]="tabs"></app-shelf-tabs>
// Separate from app-page-tabs, which the pages outside the bookcase still use.
@Component({
  selector: 'app-shelf-tabs',
  standalone: true,
  imports: [RouterLink, TipDirective],
  templateUrl: './shelf-tabs.component.html',
  styleUrls: ['./shelf-tabs.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ShelfTabsComponent {
  /** Names the row for screen readers: "Discover" */
  readonly label = input.required<string>();
  readonly tabs = input.required<ShelfTab[]>();
  /** Where the current tab leads when pressed again */
  readonly back = input.required<string>();

  private readonly router = inject(Router);
  // The address without query or fragment, so a sort or filter keeps the tab current
  private readonly path = toSignal(
    this.router.events.pipe(
      filter((e) => e instanceof NavigationEnd),
      map(() => this.router.url),
    ),
    { initialValue: this.router.url },
  );
  private readonly currentPath = computed(() => this.path().split(/[?#]/)[0]);

  isCurrent(tab: ShelfTab): boolean {
    const path = this.currentPath();
    return path === tab.route || (!tab.exact && path.startsWith(tab.route + '/'));
  }
}
