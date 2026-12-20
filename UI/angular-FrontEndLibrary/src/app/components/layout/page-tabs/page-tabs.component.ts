import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { NnIconDirective } from '../nn-icon/nn-icon.directive';

/** One tab: a page of the section, with an optional count badge */
export interface PageTab {
  label: string;
  icon: string; // a bootstrap icon class, e.g. 'bi-bookshelf'
  /** Left out on a tab that is still to come (soon) */
  route?: string;
  count?: number | null; // null or 0: no badge
  /** The count waits for my answer: amber, also on the current tab */
  waiting?: boolean;
  /** Current only on exactly this route: for a tab whose route the others start with (/friends) */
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
  imports: [RouterLink, RouterLinkActive, NnIconDirective],
})
export class PageTabsComponent {
  /** Names the row for screen readers: "My books" */
  readonly label = input.required<string>();
  readonly tabs = input.required<PageTab[]>();
}
