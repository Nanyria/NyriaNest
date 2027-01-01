import {
  Component,
  ElementRef,
  HostListener,
  ChangeDetectionStrategy,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { NavigationEnd, Router, RouterModule } from '@angular/router';
import { filter } from 'rxjs';
import {
  FRIENDS_NAV,
  MAIN_NAV,
  NavArt,
  NavGroup,
  NavItem,
  SETTINGS_NAV,
  isNavGroup,
} from '../nav-items';
import { NnIconDirective } from '../nn-icon/nn-icon.directive';
import { TipDirective } from '../tip/tip.directive';

// A tab either opens a page or a sheet with a group's links above the bar
interface BottomTab {
  id: string;
  label: string;
  icon: string;
  art?: NavArt; // the painted icon, as on the desktop bar
  route?: string;
  activeFor?: string[]; // other pages the tab is highlighted on
  group?: NavGroup;
}

const link = (route: string): NavItem =>
  MAIN_NAV.find((e): e is NavItem => !isNavGroup(e) && e.route === route)!;
const group = (id: string): NavGroup =>
  MAIN_NAV.find((e): e is NavGroup => isNavGroup(e) && e.id === id)!;

const HOME = link('/home');
const LIBRARY = link('/library');
const MY_BOOKS = group('my-books');
const DISCOVER = link('/discover');

// Main navigation on small screens: a bar fixed to the bottom of the window
@Component({
  selector: 'app-bottom-nav',
  standalone: true,
  templateUrl: './bottom-nav.component.html',
  styleUrls: ['./bottom-nav.component.css', './bottom-nav.bookcase.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [TipDirective, RouterModule, NgTemplateOutlet, NnIconDirective],
})
export class BottomNavComponent {
  openSheet: string | null = null; // id of the tab whose sheet is open

  readonly tabs: BottomTab[] = [
    { id: 'home', label: HOME.label, icon: HOME.icon, art: HOME.art, route: HOME.route },
    { id: 'library', label: LIBRARY.label, icon: LIBRARY.icon, art: LIBRARY.art, route: LIBRARY.route },
    // The same order as the desktop bar (#206), Friends with its own tab
    { id: 'discover', label: DISCOVER.label, icon: DISCOVER.icon, art: DISCOVER.art, route: DISCOVER.route },
    { id: 'friends', label: FRIENDS_NAV.label, icon: FRIENDS_NAV.icon, art: FRIENDS_NAV.art, route: FRIENDS_NAV.route },
    { id: MY_BOOKS.id, label: MY_BOOKS.label, icon: MY_BOOKS.icon, art: MY_BOOKS.art, group: MY_BOOKS },
    // The pages listed on More, so it stays highlighted on them
    {
      id: 'more',
      label: 'More',
      icon: 'bi-three-dots',
      route: '/more',
      activeFor: ['/admin', SETTINGS_NAV.route!],
    },
  ];

  constructor(
    private router: Router,
    private elementRef: ElementRef,
  ) {
    this.router.events
      .pipe(filter((event) => event instanceof NavigationEnd))
      .subscribe(() => (this.openSheet = null));
  }

  get openTab(): BottomTab | undefined {
    return this.tabs.find((tab) => tab.id === this.openSheet);
  }

  isActive(tab: BottomTab): boolean {
    const routes = tab.group
      ? tab.group.items.flatMap((item) => (item.route ? [item.route] : []))
      : [tab.route!, ...(tab.activeFor ?? [])];
    return routes.some((route) => this.router.url.startsWith(route));
  }

  toggleSheet(id: string): void {
    this.openSheet = this.openSheet === id ? null : id;
  }

  // Close the sheet when tapping anywhere outside the bar and the sheet
  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent) {
    if (!this.elementRef.nativeElement.contains(event.target)) {
      this.openSheet = null;
    }
  }

  @HostListener('document:keydown.escape')
  onEscape() {
    this.openSheet = null;
  }
}
