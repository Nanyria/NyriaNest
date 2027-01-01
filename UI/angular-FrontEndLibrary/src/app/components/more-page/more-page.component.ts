import { Component, ChangeDetectionStrategy } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { Router, RouterModule } from '@angular/router';
import { AuthService } from '../../Services/auth.service';
import { ReportedReviewsCountService } from '../../Services/reported-reviews-count.service';
import { ILoggedInUser } from '../../Models/interfaces';
import { ADMIN_NAV, CHALLENGES_NAV, MORE_LINKS, MY_REVIEWS_NAV, NavItem, SETTINGS_NAV } from '../layout/nav-items';
import { NnIconDirective } from '../layout/nn-icon/nn-icon.directive';
import { TipDirective } from '../layout/tip/tip.directive';

// The bottom bar's More tab on small screens: everything without its own tab
@Component({
  selector: 'app-more-page',
  standalone: true,
  templateUrl: './more-page.component.html',
  styleUrls: ['./more-page.component.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [TipDirective, RouterModule, NgTemplateOutlet, NnIconDirective],
})
export class MorePageComponent {
  readonly links = MORE_LINKS;
  readonly adminGroup = ADMIN_NAV;
  readonly myReviews = MY_REVIEWS_NAV;
  readonly challenges = CHALLENGES_NAV;
  readonly settings = SETTINGS_NAV;
  currentUser: ILoggedInUser | null = null;
  adminOpen = false;

  constructor(
    private authService: AuthService,
    private router: Router,
    private reportedCount: ReportedReviewsCountService,
  ) {
    this.authService.getCurrentUser().subscribe((user) => {
      this.currentUser = user;
    });
    if (this.isAdmin) this.reportedCount.refresh();
  }

  /** The number beside a menu item (#190); 0 = none shown */
  countOf(item: NavItem): number {
    return item.count === 'reportedReviews' ? this.reportedCount.count() : 0;
  }

  get adminCount(): number {
    return this.adminGroup.items.reduce((sum, item) => sum + this.countOf(item), 0);
  }

  get isAdmin(): boolean {
    return !!this.currentUser?.adminRole || !!this.currentUser?.isSuperAdmin;
  }

  logout(): void {
    this.authService.logout();
    this.router.navigate(['']);
  }
}
