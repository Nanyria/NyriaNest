import { inject } from '@angular/core';
import { Router, Routes } from '@angular/router';
import { map, take } from 'rxjs';
import { AuthService } from './Services/auth.service';
import { LibraryComponent } from './components/user-library/library-page/library.page.component';
import { AddBookComponent } from './components/admin/addBook/addBook.component';
import { HomePageComponent } from './components/home/home-page/home-page.component';
import { UserPageComponent } from './components/Users/user-page/user-page.component';
import { UserSettingsComponent } from './components/Users/user-settings/user-settings-component';
import { MyRequestsComponent } from './components/Users/my-requests/my-requests.component';
import { UserReadlistComponent } from './components/Users/user-readlist/user-readlist-component';
import { MyLoansComponent } from './components/Users/my-loans/my-loans.component';
import { MyOwnedBooksComponent } from './components/Users/my-owned-books/my-owned-books.component';
import { AdminPageComponent } from './components/admin/admin-page/admin-page.component';
import { ManageBooksComponent } from './components/admin/manage-books/manage-books.component';
import { ManageUsersComponent } from './components/admin/manage-users/manage-users.component';
import { UserDetailsComponent } from './components/admin/user-details/user-details.component';
import { ReportedReviewsComponent } from './components/admin/reported-reviews/reported-reviews.component';
import { AuthGuard } from './Services/auth.guard';
import { unsavedChangesGuard } from './Services/unsaved-changes.guard';
import { StartPageComponent } from './components/start-page/start-page.component';
import { MorePageComponent } from './components/more-page/more-page.component';
import { NotificationsPageComponent } from './components/Users/notifications-page/notifications-page.component';
import { FriendsPageComponent } from './components/Users/friends-page/friends-page.component';
import { FriendsListComponent } from './components/Users/friends-page/friends-list/friends-list.component';
import { FriendRequestsComponent } from './components/Users/friends-page/friend-requests/friend-requests.component';
import { MemberPageComponent } from './components/Users/member-page/member-page.component';
import { UserReviewsPageComponent } from './components/Users/user-reviews-page/user-reviews-page.component';
import { DiscoverReviewsPageComponent } from './components/discover/discover-reviews-page/discover-reviews-page.component';
import { DiscoverPageComponent } from './components/discover/discover-page/discover-page.component';
import { DiscoverOverviewComponent } from './components/discover/discover-overview/discover-overview.component';
import { DiscoverBooksPageComponent } from './components/discover/discover-books-page/discover-books-page.component';
import { NEW_ARRIVALS, READER_FAVORITES } from './components/discover/discover-books-page/discover-books';
export const routes: Routes = [
  { path: '', component: StartPageComponent, canActivate: [AuthGuard] }, // logged in: the guard sends you to /home
  // Only while the bookcase is being built: its parts on one page. Delete with bookcase-demo
  { path: 'dev/bookcase', loadComponent: () => import('./components/layout/bookcase-demo/bookcase-demo.component').then((m) => m.BookcaseDemoComponent) },
  // Resetting a forgotten password (#51), in the start page's card. Open to everyone:
  // they're for people who can't log in (and Settings links to the first one).
  { path: 'forgot-password', component: StartPageComponent, data: { mode: 'forgot' } },
  { path: 'reset-password', component: StartPageComponent, data: { mode: 'reset' } },
  {
    path: '',
    canActivateChild: [AuthGuard],
    children: [
      { path: 'home', component: HomePageComponent },
      { path: 'library', component: LibraryComponent },
      // The bottom bar's More tab on small screens
      { path: 'more', component: MorePageComponent },
      // Every notification, read and unread; the topbar's bell links here (#91)
      { path: 'notifications', component: NotificationsPageComponent },
      // Friends, friend requests and the sharing settings per friend (#84). The frame
      // (header, search, tabs) stays put; the tabs are its children.
      {
        path: 'friends',
        component: FriendsPageComponent,
        children: [
          { path: '', component: FriendsListComponent },
          { path: 'requests', component: FriendRequestsComponent },
        ],
      },
      // A member's page (#144): who they are, the friendship, and for friends the sharing
      { path: 'users/:userName', component: MemberPageComponent },
      // Their reviews (#188): "See all" on the user page, and My reviews in the user menu
      { path: 'users/:userName/reviews', component: UserReviewsPageComponent },
      // Discover > Reviews (#194): other readers' reviews of books I can get. A page of its own
      // until it moves into the bookcase (then a child of Discover); before Discover, so it wins
      { path: 'discover/reviews', component: DiscoverReviewsPageComponent },
      // Discover: the first part of the app in the wooden bookcase (the compass in the navbar),
      // a frame around its pages as My bookshelf is
      {
        path: 'discover',
        component: DiscoverPageComponent,
        children: [
          { path: '', component: DiscoverOverviewComponent },
          { path: 'new-arrivals', component: DiscoverBooksPageComponent, data: { books: NEW_ARRIVALS } },
          { path: 'favorites', component: DiscoverBooksPageComponent, data: { books: READER_FAVORITES } },
        ],
      },
      // A short address for my own reviews (#188)
      {
        path: 'reviews',
        pathMatch: 'full',
        redirectTo: () => {
          const router = inject(Router);
          return inject(AuthService).getCurrentUser().pipe(
            take(1),
            map((me) => (me ? router.createUrlTree(['/users', me.userName, 'reviews']) : router.createUrlTree(['/home'])))
          );
        }
      },
      // The in-app EPUB reader (#27). Loaded only when opened, so foliate-js isn't in the first load
      {
        path: 'read/:bookId',
        loadComponent: () => import('./components/books/reader/reader.component').then((m) => m.ReaderComponent),
      },
      // The add/edit book page. Where it's opened from decides where the book goes
      // (data.area, #83): 'my' = the user's own books, 'admin' = Manage books, where
      // adding puts an e-book in the shared library. Kept outside the 'my' and 'admin'
      // wrappers so all four lay out the same; listed first so those routes don't claim them.
      { path: 'my/owned-books/add', component: AddBookComponent, data: { area: 'my' }, canDeactivate: [unsavedChangesGuard] },
      { path: 'my/owned-books/:id/edit', component: AddBookComponent, data: { area: 'my' }, canDeactivate: [unsavedChangesGuard] },
      { path: 'admin/manage-books/add', component: AddBookComponent, data: { area: 'admin' }, canDeactivate: [unsavedChangesGuard] },
      { path: 'admin/manage-books/:id/edit', component: AddBookComponent, data: { area: 'admin' }, canDeactivate: [unsavedChangesGuard] },
      // Old URL, so links and bookmarks still work: adding your own book is open to everyone
      { path: 'add-book', redirectTo: '/my/owned-books/add', pathMatch: 'full' },
      // The reader's own pages (the topbar's My books menu), framed by UserPageComponent
      {
        path: 'my',
        component: UserPageComponent,
        children: [
          // The books on the user's own shelf and who has borrowed them (#83)
          { path: 'owned-books', component: MyOwnedBooksComponent },
          { path: 'reading-list', component: UserReadlistComponent },
          // The books I've borrowed, from friends and the shared library (#65, #85)
          { path: 'loans', component: MyLoansComponent },
          // Books I've asked friends to lend me: open requests and reservations together (#85)
          { path: 'requests', component: MyRequestsComponent },
          // Old URL: My reservations became part of My requests
          { path: 'reservations', redirectTo: 'requests', pathMatch: 'full' },
          { path: '', redirectTo: 'owned-books', pathMatch: 'full' }
        ]
      },
      // Settings: /settings/profile, /settings/security and /settings/notifications (#189). One
      // route with a parameter, so switching between them keeps the same page (and any unsaved
      // edits). Phones show them all on one scrolling page. Lays itself out, so it isn't framed by UserPageComponent.
      { path: 'settings', redirectTo: 'settings/profile', pathMatch: 'full' },
      {
        path: 'settings/:section',
        component: UserSettingsComponent,
        canDeactivate: [unsavedChangesGuard],
        // Switching sections keeps the page (and edits), so don't ask then; leaving Settings still asks
        runGuardsAndResolvers: () => false,
      },
      // Old My page URLs, so existing links and bookmarks still work
      { path: 'user-page/readlist', redirectTo: '/my/reading-list', pathMatch: 'full' },
      { path: 'user-page/checkouts', redirectTo: '/my/loans', pathMatch: 'full' },
      { path: 'user-page/reservations', redirectTo: '/my/requests', pathMatch: 'full' },
      { path: 'user-page/settings', redirectTo: '/settings/profile', pathMatch: 'full' },
      { path: 'user-page', redirectTo: '/settings/profile', pathMatch: 'full' },
      {
        path: 'admin',
        component: AdminPageComponent,
        children: [
          { path: 'manage-books', component: ManageBooksComponent },
          { path: 'manage-users', component: ManageUsersComponent },
          { path: 'users/:id', component: UserDetailsComponent }, // a user's details (#63)
          { path: 'reported-reviews', component: ReportedReviewsComponent }, // keep or delete them (#190)
        ]
      },
    ]
  }
];