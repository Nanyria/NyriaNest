import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { IsActiveMatchOptions, RouterLink, RouterLinkActive } from '@angular/router';
import { NnIconDirective } from '../nn-icon/nn-icon.directive';
import { TipDirective } from '../tip/tip.directive';

/** One tab: a page of the section, with an optional count badge */
export interface PageTab {
  label: string;
  icon: string; // a bootstrap icon class, e.g. 'bi-bookshelf'
  /** Left out on a tab that is still to come (soon) */
  route?: string;
  count?: number | null; // null or 0: no badge
  /** The count waits for my answer: amber, also on the current tab */
  waiting?: boolean;
  /** Current only on exactly this path: for a tab whose route the others start with (/friends).
   *  Query params don't count, so a filter in the URL (/friends?show=…) keeps it current. */
  exact?: boolean;
  /** Still to come: shown greyed out with "Soon", not a link (Recommendations on Discover) */
  soon?: boolean;
}

// The folder tabs that tie a section's pages together (#85 10b), standing on the top
// edge of the section's card: My books (UserPageComponent) and Friends. Each tab is a
// route, so refresh and Back keep it. The section's frame builds the tabs and their
// counts, and places the row (its class sets where; the tabs only fill it).
@Component({
  selector: 'app-page-tabs',
  standalone: true,
  templateUrl: './page-tabs.component.html',
  styleUrls: ['./page-tabs.component.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [TipDirective, RouterLink, RouterLinkActive, NnIconDirective],
})
export class PageTabsComponent {
  /** Names the row for screen readers: "My bookshelf" */
  readonly label = input.required<string>();
  readonly tabs = input.required<PageTab[]>();

  // An exact tab: the same path, whatever the query params, matrix params or fragment
  readonly exactPath: IsActiveMatchOptions = { paths: 'exact', queryParams: 'ignored', matrixParams: 'ignored', fragment: 'ignored' };
  // Any other tab: its route or a page under it (what { exact: false } means)
  readonly subsetPath: IsActiveMatchOptions = { paths: 'subset', queryParams: 'subset', matrixParams: 'ignored', fragment: 'ignored' };
}
