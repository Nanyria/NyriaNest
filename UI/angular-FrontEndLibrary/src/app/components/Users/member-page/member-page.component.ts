import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, Params, PRIMARY_OUTLET, Router, RouterLink, UrlTree } from '@angular/router';
import { Observable } from 'rxjs';
import { FriendsService } from '../../../Services/friends.service';
import { FriendActionsService } from '../../../Services/friend-actions.service';
import { UserPage, UserPageReview } from '../../../Models/interfaces';
import { ReviewService } from '../../../Services/review.service';
import { BookPopupService } from '../../../Services/book-popup.service';
import { ReviewCardComponent } from '../../books/review-card/review-card.component';
import { FriendshipStatus } from '../../../Helpers/Enums/enum';
import { DEFAULT_PROFILE_PICTURE } from '../../../Helpers/profile-pictures';
import { onAvatarError } from '../friends-page/friends.store';
import { MenuDirective } from '../../layout/menu/menu.directive';
import { ScrollStripComponent } from '../../layout/scroll-strip/scroll-strip.component';
import { TipDirective } from '../../layout/tip/tip.directive';

const RECENT_REVIEWS = 5;

/** The breadcrumb step before the name (#197): the page I came from, as a link back */
export interface BreadcrumbStep {
  label: string;
  path: string[];
  queryParams: Params;
}

// The pages a member page can name as where I came from; any other page (Home too) gives none
function stepFrom(url: UrlTree | undefined, userName: string): BreadcrumbStep | null {
  const segments = url?.root.children[PRIMARY_OUTLET]?.segments.map((s) => s.path) ?? [];
  const path = ['/', ...segments];
  const at = (label: string): BreadcrumbStep => ({ label, path, queryParams: url?.queryParams ?? {} });
  switch (segments.join('/')) {
    case 'friends': return at('Friends');
    case 'friends/requests': return at('Friend requests');
    case 'discover/reviews': return at('Discover');
    case 'notifications': return at('Notifications');
    case 'library': return at('Library');
  }
  const [users, name, reviews, ...rest] = segments;
  if (users !== 'users' || !name || rest.length) return null;
  if (!reviews) return name === userName ? null : at(name); // another member's page
  // A reviews page, but not this member's own: going up from it adds no step
  return reviews === 'reviews' && name !== userName ? at(`${name}'s reviews`) : null;
}

// A member's page at /users/:userName (#144). Any logged-in member sees the user name, picture,
// bio, how many books they have (#176) and the friendship from my side, with its buttons; friends
// also see the name, "Friends since" and what they share with me. My switches stay on the Friends
// page ("Sharing settings" in the Friends menu). My own page shows what others see. The server
// decides what's in the response. (Not UserPageComponent: that's the old My page frame.)
@Component({
  selector: 'app-member-page',
  standalone: true,
  templateUrl: './member-page.component.html',
  styleUrls: ['./member-page.component.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [TipDirective, DatePipe, RouterLink, MenuDirective, ReviewCardComponent, ScrollStripComponent],
})
export class MemberPageComponent {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private friendsService = inject(FriendsService);
  private actions = inject(FriendActionsService);
  private reviewService = inject(ReviewService);
  private bookPopup = inject(BookPopupService);
  readonly defaultPicture = DEFAULT_PROFILE_PICTURE;
  readonly onAvatarError = onAvatarError;
  readonly Status = FriendshipStatus;

  readonly page = signal<UserPage | null>(null);
  readonly state = signal<'loading' | 'not-found' | 'error' | 'ready'>('loading');

  // The user name in the URL, also when no page loads (for "not found")
  readonly userName = signal('');

  // The breadcrumb's step before the name (#197), set on arriving; null = Home / name
  readonly from = signal<BreadcrumbStep | null>(null);

  /** Recent reviews (#188): their latest few; null while loading, 'error' when they couldn't load */
  readonly recentReviews = signal<UserPageReview[] | null | 'error'>(null);

  // A friendship button waiting for the server, so it can't be clicked twice
  readonly busy = signal(false);

  constructor() {
    // Another member's page (e.g. from a link on this one) reuses the component
    this.route.paramMap.pipe(takeUntilDestroyed(inject(DestroyRef))).subscribe((params) => {
      this.userName.set(params.get('userName') ?? '');
      // Read while the navigation here runs; a reload or a pasted link has no previous one
      const previous = this.router.currentNavigation()?.previousNavigation?.finalUrl;
      this.from.set(stepFrom(previous, this.userName()));
      this.page.set(null);
      this.load();
      this.recentReviews.set(null);
      this.loadReviews();
    });
    // A review saved in the popup (opened from a title here) shows at once
    this.bookPopup.changed$.pipe(takeUntilDestroyed()).subscribe(() => this.loadReviews());
  }

  loadReviews(): void {
    const userName = this.userName();
    this.reviewService.getUserReviews(userName, RECENT_REVIEWS).subscribe({
      next: (response) => {
        if (this.userName() === userName) this.recentReviews.set(response.result ?? []);
      },
      error: () => {
        if (this.userName() === userName) this.recentReviews.set('error');
      },
    });
  }

  /** A slide (#188): the review in the book's popup; a book I can't open (deleted, or someone's
   *  private copy) has none, so the reviews page shows it instead */
  openReview(review: UserPageReview): void {
    if (review.bookId !== null) this.bookPopup.openById(review.bookId, review.id);
    else this.router.navigate(['/users', this.userName(), 'reviews'], { queryParams: { review: review.id } });
  }

  // Only the first load shows "Loading…"; a reload after a change keeps the page in place
  load(): void {
    if (!this.page()) this.state.set('loading');
    this.friendsService.getUserPage(this.userName()).subscribe({
      next: (response) => {
        this.page.set(response.result);
        this.state.set('ready');
      },
      error: (err: HttpErrorResponse) => this.state.set(err.status === 404 ? 'not-found' : 'error'),
    });
  }

  // ---------- The friendship from my side ----------
  send(): void {
    this.run(this.actions.send(this.page()!.userName));
  }

  accept(): void {
    const p = this.page()!;
    this.run(this.actions.accept(p.friendshipId!, p.userName));
  }

  decline(): void {
    const p = this.page()!;
    this.run(this.actions.decline(p.friendshipId!, p.userName));
  }

  cancel(): void {
    const p = this.page()!;
    this.run(this.actions.cancel(p.friendshipId!, p.userName));
  }

  remove(): void {
    const p = this.page()!;
    this.run(this.actions.remove(p.friendshipId!, p.userName));
  }

  // The service shows the toast; either way reload, so the page shows what's true now
  private run(call: Observable<boolean>): void {
    this.busy.set(true);
    call.subscribe({
      next: () => this.load(),
      complete: () => this.busy.set(false),
    });
  }
}
