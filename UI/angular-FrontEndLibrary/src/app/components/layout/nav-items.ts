// Main navigation, shared by the topbar (desktop) and the drawer (small screens)

// The desktop topbar's painted icon (assets/images/nav-bar/art, theme.css "Navbar art"):
// name picks the nav-art--… sizes, rest is the normal icon, sunk the one in the shield
export interface NavArt {
  name: 'home' | 'library' | 'discover' | 'friends' | 'mybooks' | 'admin' | 'bell';
  rest: string;
  sunk: string;
}

export interface NavItem {
  label: string;
  icon: string;
  art?: NavArt;
  route?: string; // No route = placeholder for a feature without backend support
  count?: 'reportedReviews'; // A number beside the label, things waiting for an admin (#190)
}

export interface NavGroup {
  id: string;
  label: string;
  icon: string;
  art?: NavArt;
  items: NavItem[];
}

export type NavEntry = NavItem | NavGroup;

export const isNavGroup = (entry: NavEntry): entry is NavGroup =>
  'items' in entry;

// The My bookshelf pages: the topbar's My bookshelf menu, and the tab row and header on those
// pages (UserPageComponent with layout/page-tabs), so the names are written once
export const MY_BOOKS_NAV: NavGroup = {
  id: 'my-books',
  label: 'My bookshelf',
  icon: 'nn-icon-mybooks',
  art: { name: 'mybooks', rest: 'chest', sunk: 'chest' },
  items: [
    { label: 'My books', icon: 'nn-icon-ownedbooks', route: '/my/owned-books' },
    { label: 'Reading list', icon: 'nn-icon-readinglist', route: '/my/reading-list' },
    { label: 'Loans', icon: 'nn-icon-loans', route: '/my/loans' },
    { label: 'Requests', icon: 'nn-icon-requests', route: '/my/requests' },
  ],
};

export const FRIENDS_NAV: NavItem = {
  label: 'Friends',
  icon: 'nn-icon-friends',
  art: { name: 'friends', rest: 'users', sunk: 'users' },
  route: '/friends',
};

export const MAIN_NAV: NavEntry[] = [
  { label: 'Home', icon: 'nn-icon-home', route: '/home', art: { name: 'home', rest: 'home', sunk: 'home' } },
  { label: 'Library', icon: 'nn-icon-library', route: '/library', art: { name: 'library', rest: 'book', sunk: 'book' } },
  {
    id: 'discover',
    label: 'Discover',
    icon: 'nn-icon-explore',
    art: { name: 'discover', rest: 'compass', sunk: 'compass' },
    items: [
      { label: 'Recommendations', icon: 'bi-stars' },
      { label: 'Reviews', icon: 'bi-chat-left-text', route: '/discover/reviews' },
    ],
  },
  FRIENDS_NAV,
  MY_BOOKS_NAV,
];

export const ADMIN_NAV: NavGroup = {
  id: 'admin',
  label: 'Admin',
  icon: 'nn-icon-admin',
  // admin.webp already has a shield, so the selected state shows the key alone
  art: { name: 'admin', rest: 'admin', sunk: 'key' },
  items: [
    { label: 'Dashboard', icon: 'bi-speedometer2' },
    { label: 'Manage books', icon: 'bi-journals', route: '/admin/manage-books' },
    { label: 'Add e-book', icon: 'nn-icon-addbook', route: '/admin/manage-books/add' },
    { label: 'Manage users', icon: 'bi-people', route: '/admin/manage-users' },
    { label: 'Reported reviews', icon: 'bi-flag', route: '/admin/reported-reviews', count: 'reportedReviews' }, // #190
  ],
};

// The user menu (desktop) and the More page (small screens), above Settings (#84)
// /reviews redirects to my own reviews page, /users/<me>/reviews (#188)
export const MY_REVIEWS_NAV: NavItem = {
  label: 'My reviews',
  icon: 'bi-chat-square-quote',
  route: '/reviews',
};

// No route yet: shown as Soon (#206 moved it out of the bar, Friends took its place)
export const CHALLENGES_NAV: NavItem = {
  label: 'Challenges',
  icon: 'nn-icon-challenges',
};

export const SETTINGS_NAV: NavItem = {
  label: 'Settings',
  icon: 'bi-gear',
  route: '/settings',
};

// Small screens: Home, Library and Friends have their own tabs in the bottom bar, any
// other plain link goes on the More page (none at the moment)
const BOTTOM_TAB_ROUTES = ['/home', '/library', '/friends'];
export const MORE_LINKS: NavItem[] = MAIN_NAV.filter(
  (entry): entry is NavItem =>
    !isNavGroup(entry) && !BOTTOM_TAB_ROUTES.includes(entry.route ?? ''),
);
