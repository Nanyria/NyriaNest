import {
  Component,
  ElementRef,
  HostListener,
  ChangeDetectionStrategy,
  inject,
} from '@angular/core';
import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { NavigationEnd, Router, RouterModule } from '@angular/router';
import { filter } from 'rxjs';
import { AuthService } from '../../../Services/auth.service';
import { BookcasePageService } from '../../../Services/bookcase-page.service';
import { LibraryUiService } from '../../../Services/library-ui.service';
import { NotificationService } from '../../../Services/notification.service';
import { ToastService } from '../../../Services/toast.service';
import { LibraryService } from '../../../Services/library.services';
import { BookPopupService } from '../../../Services/book-popup.service';
import { ReportedReviewsCountService } from '../../../Services/reported-reviews-count.service';
import { ILoggedInUser, LibraryBook, NotificationItem } from '../../../Models/interfaces';
import { searchSuggestions } from '../../../Helpers/library';
import { DEFAULT_PROFILE_PICTURE } from '../../../Helpers/profile-pictures';
import { notificationLink } from '../../../Helpers/notification-links';
import {
  ADMIN_NAV,
  CHALLENGES_NAV,
  MY_REVIEWS_NAV,
  MAIN_NAV,
  NavArt,
  NavGroup,
  NavItem,
  SETTINGS_NAV,
  isNavGroup,
} from '../nav-items';
import { NnIconDirective } from '../nn-icon/nn-icon.directive';
import { PlankComponent } from '../plank/plank.component';
import { TipDirective } from '../tip/tip.directive';

type TopbarEntry =
  | { kind: 'link'; item: NavItem }
  | { kind: 'group'; group: NavGroup };

@Component({
  selector: 'app-topbar',
  standalone: true,
  templateUrl: './topbar.component.html',
  styleUrls: ['./topbar.component.css', './topbar.bookcase.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [TipDirective, RouterModule, NgTemplateOutlet, DatePipe, NnIconDirective, PlankComponent],
})
export class TopbarComponent {
  currentUser: ILoggedInUser | null = null;
  openMenu: string | null = null; // id of the open dropdown, 'user' for the user menu
  searchQuery = '';
  searchOpen = false; // small screens: the search field covers the bar
  searchClosing = false; // small screens: rolling back up, still covering the bar
  private closeTimer?: ReturnType<typeof setTimeout>;
  readonly bookcaseTitle = inject(BookcasePageService).title; // small screens: the page's title on the top shelf
  isScrolled = window.scrollY > 0; // phones: clear at the top, frosted below it

  // No Home link here: the logo leads home
  readonly entries: TopbarEntry[] = MAIN_NAV.filter(
    (entry) => isNavGroup(entry) || entry.route !== '/home',
  ).map((entry) =>
    isNavGroup(entry)
      ? { kind: 'group', group: entry }
      : { kind: 'link', item: entry },
  );
  readonly adminGroup = ADMIN_NAV;
  // The bell's painted icon, with the same shield as the nav links on Notifications
  readonly bellArt: NavArt = { name: 'bell', rest: 'bell', sunk: 'bell' };
  readonly myReviews = MY_REVIEWS_NAV;
  readonly challenges = CHALLENGES_NAV;
  readonly defaultPicture = DEFAULT_PROFILE_PICTURE;

  // The bell's dropdown: the newest unread notifications, loaded each time it opens
  bellItems: NotificationItem[] = [];
  bellState: 'loading' | 'error' | 'ready' = 'loading';
  readonly bellLimit = 3;

  constructor(
    private authService: AuthService,
    private libraryUi: LibraryUiService,
    private libraryService: LibraryService,
    private bookPopup: BookPopupService,
    private notificationService: NotificationService,
    private reportedCount: ReportedReviewsCountService,
    private toast: ToastService,
    private router: Router,
    private elementRef: ElementRef,
  ) {
    this.searchQuery = String(this.router.parseUrl(this.router.url).queryParams['q'] ?? '');
    this.authService.getCurrentUser().subscribe((user) => {
      const wasAdmin = this.isAdmin;
      this.currentUser = user;
      if (this.isAdmin && !wasAdmin) this.reportedCount.refresh();
    });

    this.router.events
      .pipe(filter((event) => event instanceof NavigationEnd))
      .subscribe(() => {
        this.openMenu = null;
        this.closeSearch();
        this.hideSuggestions();
        this.searchQuery = String(this.router.parseUrl(this.router.url).queryParams['q'] ?? '');
      });
  }

  // A picture that can't be loaded (removed, or a deleted upload) shows the default
  // instead of a broken image. Only once, so a missing default can't loop.
  onAvatarError(event: Event): void {
    const img = event.target as HTMLImageElement;
    if (!img.src.endsWith(this.defaultPicture)) img.src = this.defaultPicture;
  }

  get unreadCount(): number {
    return this.notificationService.unreadCount();
  }

  get hasNewNotification(): boolean {
    return this.unreadCount > 0;
  }

  toggleNotifications(): void {
    this.toggleMenu('notifications');
    if (this.openMenu === 'notifications') this.loadBellItems();
  }

  loadBellItems(): void {
    this.bellState = 'loading';
    this.notificationService.getNotifications(true, 1, this.bellLimit).subscribe({
      next: (response) => {
        this.bellItems = response.result.items;
        this.bellState = 'ready';
      },
      error: () => (this.bellState = 'error'),
    });
  }

  readonly notificationLink = notificationLink;

  // A notification with a page (e.g. friend requests → Friends) opens it and closes the bell;
  // the others stay in the list, shown as read
  openNotification(item: NotificationItem): void {
    this.markAsRead(item);
    const link = notificationLink(item);
    if (!link) return;
    this.openMenu = null;
    // #189: a friend's review opens the book's popup on it, not a page
    if (link.popup) this.bookPopup.openById(link.popup.bookId, link.popup.reviewId);
    else this.router.navigate([link.route], { queryParams: link.queryParams });
  }

  // Stays in the list, shown as read, so the list doesn't jump under the pointer
  markAsRead(item: NotificationItem): void {
    if (item.isRead) return;
    this.notificationService.markAsRead(item.id).subscribe({
      next: () => (item.isRead = true),
      error: () => this.toast.error("Couldn't mark the notification as read"),
    });
  }

  markAllAsRead(): void {
    this.notificationService.markAllAsRead().subscribe({
      next: () => this.bellItems.forEach((item) => (item.isRead = true)),
      error: () => this.toast.error("Couldn't mark the notifications as read"),
    });
  }

  get hasUnreadInBell(): boolean {
    return this.bellItems.some((item) => !item.isRead);
  }

  get isAdmin(): boolean {
    return !!this.currentUser?.adminRole || !!this.currentUser?.isSuperAdmin;
  }

  // A dropdown is highlighted while one of its pages is open
  isGroupActive(group: NavGroup): boolean {
    return group.items.some(
      (item) => !!item.route && this.router.url.startsWith(item.route),
    );
  }

  // The user menu too: its pages are My reviews and Settings (Challenges has none yet)
  get isUserMenuActive(): boolean {
    return this.isMyReviewsPage || this.router.url.startsWith(SETTINGS_NAV.route!);
  }

  // /reviews redirects, so My reviews is the address it ends on: /users/<me>/reviews, my own only
  /** On the notifications page the bell is the current page (#206) */
  get isNotificationsPage(): boolean {
    return this.router.url.startsWith('/notifications');
  }

  get isMyReviewsPage(): boolean {
    const me = this.currentUser?.userName;
    const segments = this.router.parseUrl(this.router.url).root.children['primary']?.segments.map((s) => s.path);
    return !!me && segments?.length === 3 && segments[0] === 'users' && segments[1] === me && segments[2] === 'reviews';
  }

  // ---------- The search's dropdown (#45): the first 3 matching books ----------
  // Every book available to me, as on the Library (GET api/Library), loaded each time the
  // search gets focus; matching them as you type is the Library's own search, in the browser
  private searchBooks: LibraryBook[] | null = null; // null until loaded
  private searchFocused = false;
  /** Esc, picking a book, Enter or Filters put it away; typing or ↓ brings it back */
  private suggestionsHidden = false;
  suggestions: LibraryBook[] = [];
  /** The option marked with ↑/↓: a book, or suggestions.length for "Show all"; -1 none */
  activeOption = -1;
  readonly fallbackCover = 'assets/images/book-covers/BrownBook.svg';

  get showSuggestions(): boolean {
    return this.searchFocused && !this.suggestionsHidden && this.searchBooks !== null && !!this.searchQuery.trim();
  }

  private hideSuggestions(): void {
    this.suggestionsHidden = true;
    this.activeOption = -1;
  }

  onSearchFocus(): void {
    this.suggestionsHidden = false;
    if (this.searchFocused) return;
    this.searchFocused = true;
    this.libraryService.getAllBooks().subscribe({
      next: (response) => {
        this.searchBooks = response.result ?? [];
        this.updateSuggestions();
      },
      error: () => (this.searchBooks = null), // no dropdown; Enter still searches
    });
  }

  // Leaving the search for something outside it (not for a book in the dropdown) hides it
  onSearchFocusOut(event: FocusEvent, search: HTMLElement): void {
    if (!search.contains(event.relatedTarget as Node | null)) this.searchFocused = false;
  }

  onSearchInput(value: string): void {
    this.searchQuery = value;
    this.suggestionsHidden = false;
    this.updateSuggestions();
  }

  // The keyboard: ↓/↑ go round the books and "Show all" (focus stays in the field), Enter
  // picks the marked one (none marked: the form searches, as before), Esc puts the list away
  // (and keeps the field's text, which a search field would otherwise clear)
  onSearchKeydown(event: KeyboardEvent): void {
    const options = this.suggestions.length ? this.suggestions.length + 1 : 0;
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowUp': {
        if (!options) return;
        event.preventDefault();
        if (!this.showSuggestions) {
          this.suggestionsHidden = false;
          return;
        }
        const step = event.key === 'ArrowDown' ? 1 : -1;
        const from = this.activeOption < 0 ? (step > 0 ? -1 : options) : this.activeOption;
        this.activeOption = (from + step + options) % options;
        return;
      }
      case 'Enter':
        if (!this.showSuggestions || this.activeOption < 0) return;
        event.preventDefault();
        if (this.activeOption < this.suggestions.length) this.openBook(this.suggestions[this.activeOption]);
        else this.search(event, this.searchQuery);
        return;
      case 'Escape':
        if (!this.showSuggestions) return;
        event.preventDefault();
        this.hideSuggestions();
        return;
    }
  }

  // A book in the dropdown opens its popup in place (the shell's app-shell-book-popup)
  openBook(book: LibraryBook): void {
    this.hideSuggestions();
    this.closeSearch();
    this.bookPopup.open(book);
  }

  private updateSuggestions(): void {
    this.suggestions = searchSuggestions(this.searchBooks ?? [], this.searchQuery);
    this.activeOption = -1;
  }

  // Searching from anywhere opens the library filtered by the term
  search(event: Event, term: string) {
    event.preventDefault();
    this.closeSearch();
    this.hideSuggestions();
    this.router.navigate(['/library'], {
      queryParams: { q: term.trim() || null },
    });
  }

  // Admin pages have their own search, so the library search is hidden there
  get isAdminPage(): boolean {
    return this.router.url.startsWith('/admin');
  }

  // Focus after the field is shown; it can't take focus while hidden. Opened again while
  // it rolls up, it stays open
  openSearch(input: HTMLInputElement): void {
    clearTimeout(this.closeTimer);
    if (!this.searchOpen) this.markSearchButton();
    this.searchClosing = false;
    this.searchOpen = true;
    setTimeout(() => input.focus());
  }

  // Small screens: the scroll unrolls from the search button and rolls back into it, level with
  // it, so the bar is told where the button is, and which roll to pin the paper to: the one nearer the
  // bar's end, which moves least (topbar.component.css)
  private markSearchButton(): void {
    const bar = (this.elementRef.nativeElement as HTMLElement).querySelector<HTMLElement>('.topbar');
    const button = bar?.querySelector<HTMLElement>('.topbar__search-open');
    if (!bar || !button) return;
    const b = button.getBoundingClientRect();
    const r = bar.getBoundingClientRect();
    bar.style.setProperty('--search-top', `${b.top - r.top}px`);
    bar.style.setProperty('--search-from-left', `${b.left - r.left}px`);
    bar.style.setProperty('--search-from-width', `${b.width}px`);
    bar.style.setProperty('--scroll-paper-x', b.left - r.left < r.right - b.right ? '0%' : '100%');
  }

  // Small screens: the scroll rolls back up (topbar-roll-up, 0.45s), and only then is the bar's
  // rest shown again. At once on wider screens, where it isn't open, or with less motion asked for
  closeSearch(): void {
    if (!this.searchOpen || this.searchClosing) return;
    if (!window.matchMedia('(max-width: 991px) and (prefers-reduced-motion: no-preference)').matches) {
      this.searchOpen = false;
      return;
    }
    this.searchClosing = true;
    this.closeTimer = setTimeout(() => {
      this.searchOpen = false;
      this.searchClosing = false;
    }, 450);
  }

  get filtersOpen(): boolean {
    return this.libraryUi.filtersOpen();
  }

  // The panel opens in place on any page (the shell's app-library-filters); off Library,
  // "Apply filters" also searches for what's typed here
  openFilters(): void {
    this.hideSuggestions(); // the panel takes over from the dropdown
    this.libraryUi.toggleFilters(this.searchQuery.trim());
  }

  /** The number beside a menu item (#190); 0 = none shown */
  countOf(item: NavItem): number {
    return item.count === 'reportedReviews' ? this.reportedCount.count() : 0;
  }

  /** All of a group's counts, beside its name in the bar */
  groupCount(group: NavGroup): number {
    return group.items.reduce((sum, item) => sum + this.countOf(item), 0);
  }

  toggleMenu(id: string) {
    this.openMenu = this.openMenu === id ? null : id;
    if (id === ADMIN_NAV.id && this.openMenu === id) this.reportedCount.refresh();
  }

  // Close any open menu when clicking anywhere outside the topbar; on small screens the
  // search across the bar closes too when clicking outside it (its text is kept), unless
  // the Library's filter panel it opened is open
  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent) {
    if (!this.elementRef.nativeElement.contains(event.target)) {
      this.openMenu = null;
    }
    const target = event.target as Element | null;
    if (this.searchOpen && !this.filtersOpen && !target?.closest('.topbar__search, .topbar__search-open')) {
      this.closeSearch();
    }
  }

  @HostListener('window:scroll')
  onScroll() {
    this.isScrolled = window.scrollY > 0;
  }

  @HostListener('document:keydown.escape')
  onEscape() {
    this.openMenu = null;
    this.closeSearch();
  }

  logout() {
    this.openMenu = null;
    this.authService.logout();
    this.router.navigate(['']);
  }
}
