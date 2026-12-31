import { ChangeDetectionStrategy, Component } from '@angular/core';
import { BookcaseComponent } from '../../layout/bookcase/bookcase.component';
import { ShelfComponent } from '../../layout/shelf/shelf.component';
import { ShelfTab, ShelfTabsComponent } from '../../layout/shelf-tabs/shelf-tabs.component';
import { TitleShelfComponent } from '../../layout/title-shelf/title-shelf.component';

// Discover's pages, as the arched tabs in its title shelf. New arrivals and Reader favorites get
// their pages later; until then they show, but aren't links.
const DISCOVER_TABS: ShelfTab[] = [
  { label: 'New arrivals', picture: '/assets/images/web-icons-1/icon-hourglass.png', route: '/discover/new-arrivals', soon: true },
  { label: 'Reader favorites', picture: '/assets/images/web-icons-1/star-4-point.png', route: '/discover/favorites', soon: true },
  { label: 'Reviews', picture: '/assets/images/web-icons-1/icon-quill.png', route: '/discover/reviews' },
];

// Discover (/discover): the first page in the wooden bookcase. Its shelves come in the next steps.
@Component({
  selector: 'app-discover-page',
  standalone: true,
  imports: [BookcaseComponent, ShelfComponent, ShelfTabsComponent, TitleShelfComponent],
  templateUrl: './discover-page.component.html',
  styleUrls: ['./discover-page.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DiscoverPageComponent {
  readonly tabs = DISCOVER_TABS;
}
