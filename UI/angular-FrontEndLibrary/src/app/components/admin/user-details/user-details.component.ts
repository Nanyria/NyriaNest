import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AdminUserDetails, UserLoan, UserReservation } from '../../../Models/interfaces';
import { UserService } from '../../../Services/user.service';
import { BookService } from '../../../Services/book.services';
import { ConfirmService } from '../../../Services/confirm.service';
import { ToastService } from '../../../Services/toast.service';
import { AuthService } from '../../../Services/auth.service';
import { MenuDirective } from '../../layout/menu/menu.directive';
import { NgTemplateOutlet } from '@angular/common';
import { ReasonDialogComponent, ReasonDialogOptions } from '../../layout/reason-dialog/reason-dialog.component';
import { UserFormDialogComponent, EditableUser } from '../user-form-dialog/user-form-dialog.component';
import { UserRequestsSectionComponent } from './sections/user-requests-section.component';
import { UserBooksSectionComponent } from './sections/user-books-section.component';
import { UserReviewsSectionComponent } from './sections/user-reviews-section.component';
import { UserFriendsSectionComponent } from './sections/user-friends-section.component';
import { UserHistorySectionComponent } from './sections/user-history-section.component';
import { dateOnly, formatDay, todayIso } from '../../../Helpers/loan-dates';
import { DEFAULT_PROFILE_PICTURE } from '../../../Helpers/profile-pictures';
import {
  AdminCaller,
  canDeleteUser,
  canEditUser,
  notAllowedReason,
  roleIcon,
  roleLabel,
} from '../../../Helpers/user-admin-rules';
import { FoldPanelComponent } from '../../layout/fold-panel/fold-panel.component';

type ViewState =
  | { kind: 'loading' }
  | { kind: 'not-found' }
  | { kind: 'error' }
  | { kind: 'ready'; user: AdminUserDetails };

// The success toast once a reason dialog's action has gone through
interface PendingAction {
  options: ReasonDialogOptions;
  success: string;
}

const REASON_LABEL = 'Reason (the owner and the borrower see it)';

// A user's details for an admin (#63): profile, current loans and reservations, so an
// admin can see what the user has and put things right. Each loan action takes a reason,
// which goes to the owner and the borrower. The reading list is private and not shown.
@Component({
  selector: 'app-user-details',
  standalone: true,
  templateUrl: './user-details.component.html',
  styleUrls: ['./user-details.component.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [
    FoldPanelComponent,
    NgTemplateOutlet,
    RouterLink,
    MenuDirective,
    ReasonDialogComponent,
    UserFormDialogComponent,
    UserRequestsSectionComponent,
    UserBooksSectionComponent,
    UserReviewsSectionComponent,
    UserFriendsSectionComponent,
    UserHistorySectionComponent,
  ],
  host: { class: 'nn-compact' },
})
export class UserDetailsComponent {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private userService = inject(UserService);
  private bookService = inject(BookService);
  private confirmDialog = inject(ConfirmService);
  private toast = inject(ToastService);
  private auth = inject(AuthService);

  readonly caller: AdminCaller = { userId: this.auth.getUserId(), isSuperAdmin: this.auth.isSuperAdminFromToken() };
  readonly fallbackCover = 'assets/images/book-covers/BrownBook.svg';
  readonly defaultPicture = DEFAULT_PROFILE_PICTURE;

  readonly state = signal<ViewState>({ kind: 'loading' });
  readonly actionError = signal<string | null>(null);
  readonly editing = signal(false);
  readonly pending = signal<PendingAction | null>(null);
  // Bumped after any change, so the sections (requests, books, reviews, history) reload
  readonly version = signal(0);

  private userId = '';

  readonly user = computed(() => {
    const s = this.state();
    return s.kind === 'ready' ? s.user : null;
  });

  readonly name = computed(() => {
    const u = this.user();
    return u ? [u.firstName, u.lastName].filter(Boolean).join(' ') || u.userName : '';
  });

  readonly roleLabel = roleLabel;
  readonly roleIcon = roleIcon;
  readonly formatDay = formatDay;

  constructor() {
    this.route.paramMap.pipe(takeUntilDestroyed()).subscribe((p) => {
      this.userId = p.get('id') ?? '';
      this.load();
    });
  }

  load() {
    this.state.set({ kind: 'loading' });
    this.userService.getUserDetails(this.userId).subscribe({
      next: (res) => this.state.set({ kind: 'ready', user: res.result }),
      error: (err) => this.state.set({ kind: err?.status === 404 ? 'not-found' : 'error' }),
    });
  }

  // A section changed something: everything that could show it reloads
  onChanged() {
    this.reload();
  }

  // Reloads without the loading state, so the page doesn't jump after an action
  private reload() {
    this.version.update((v) => v + 1);
    this.userService.getUserDetails(this.userId).subscribe({
      next: (res) => this.state.set({ kind: 'ready', user: res.result }),
      error: () => this.state.set({ kind: 'error' }),
    });
  }

  // ---- profile ----

  mayEdit(u: AdminUserDetails): boolean {
    return canEditUser(this.caller, u);
  }

  mayDelete(u: AdminUserDetails): boolean {
    return canDeleteUser(this.caller, u);
  }

  notAllowed(): string {
    return notAllowedReason(this.caller);
  }

  onEditClosed(saved: EditableUser | null) {
    this.editing.set(false);
    if (!saved) return;
    this.toast.success(`${saved.userName} is updated.`);
    this.reload();
  }

  // Deleting can't be undone and removes the user's loans, reservations and reviews, so it asks first
  async delete(u: AdminUserDetails) {
    this.actionError.set(null);
    const confirmed = await this.confirmDialog.confirm({
      title: `Delete ${this.name()}?`,
      message: `The account "${u.userName}" and its loans, reservations and reviews will be removed. This can't be undone.`,
      confirmLabel: 'Delete user',
      cancelLabel: 'Keep user',
      danger: true,
      icon: 'trash',
    });
    if (!confirmed) return;

    this.userService.deleteUser(u.userId).subscribe({
      next: () => {
        this.toast.success(`${u.userName} is deleted.`, 'trash3');
        this.router.navigate(['/admin/manage-users']);
      },
      error: (err) => this.actionError.set(err?.error?.errorMessages?.[0] ?? "The user couldn't be deleted."),
    });
  }

  // ---- loans ----

  // The due day is before today (#85): a due date is midnight of its day
  isOverdue(l: UserLoan): boolean {
    return !l.reportedReturnedDate && dateOnly(l.returnDate) < todayIso();
  }

  owner(item: UserLoan | UserReservation): string {
    return item.ownerUserName ?? 'Shared library';
  }

  returnBook(l: UserLoan) {
    this.open(
      {
        kind: 'return',
        title: `Return "${l.book.title}"?`,
        message: l.reportedReturnedDate
          ? `${this.name()} reported it returned on ${formatDay(l.reportedReturnedDate)}. This confirms it.`
          : `The loan ends and the book is back with its owner.`,
        reasonLabel: REASON_LABEL,
        date: { label: 'Returned on', initial: l.reportedReturnedDate ? dateOnly(l.reportedReturnedDate) : todayIso(), min: dateOnly(l.checkOutDate) },
        confirmLabel: 'Return book',
        icon: 'box-arrow-in-down',
        action: (reason, date) => this.bookService.adminReturn(l.bookId, reason, date),
        fallbackError: "The book couldn't be returned.",
      },
      `"${l.book.title}" is returned.`,
    );
  }

  changeDueDate(l: UserLoan) {
    this.open(
      {
        kind: 'due-date',
        title: `New due date for "${l.book.title}"`,
        message: `Due ${formatDay(l.returnDate)} now.`,
        reasonLabel: REASON_LABEL,
        date: { label: 'New due date', initial: dateOnly(l.returnDate), min: dateOnly(l.checkOutDate), required: true },
        confirmLabel: 'Change due date',
        icon: 'calendar-event',
        action: (reason, date) => this.bookService.adminChangeDueDate(l.bookId, date!, reason),
        fallbackError: "The due date couldn't be changed.",
      },
      `"${l.book.title}" has a new due date.`,
    );
  }

  approveExtension(l: UserLoan) {
    this.open(
      {
        kind: 'extension-approve',
        title: `Extend "${l.book.title}"?`,
        message: `${this.name()} asked to keep it until ${formatDay(l.requestedDueDate)}.`,
        reasonLabel: REASON_LABEL,
        date: { label: 'Keep until', initial: dateOnly(l.requestedDueDate!), min: dateOnly(l.checkOutDate), required: true },
        confirmLabel: 'Approve',
        icon: 'calendar-check',
        action: (reason, date) => this.bookService.adminApproveExtension(l.bookId, reason, date),
        fallbackError: "The extension couldn't be approved.",
      },
      `The loan of "${l.book.title}" is extended.`,
    );
  }

  declineExtension(l: UserLoan) {
    this.open(
      {
        kind: 'extension-decline',
        title: `Decline the extension of "${l.book.title}"?`,
        message: `${this.name()} asked to keep it until ${formatDay(l.requestedDueDate)}. It stays due ${formatDay(l.returnDate)}.`,
        reasonLabel: REASON_LABEL,
        confirmLabel: 'Decline',
        icon: 'calendar-x',
        danger: true,
        action: (reason) => this.bookService.adminDeclineExtension(l.bookId, reason),
        fallbackError: "The extension couldn't be declined.",
      },
      `The extension of "${l.book.title}" is declined.`,
    );
  }

  private open(options: ReasonDialogOptions, success: string) {
    this.actionError.set(null);
    this.pending.set({ options, success });
  }

  onReasonDialogClosed(done: boolean) {
    const p = this.pending();
    this.pending.set(null);
    if (!done || !p) return;
    this.toast.success(p.success);
    this.reload();
  }

  // ---- reservations ----

  expected(r: UserReservation): string {
    if (r.availabilityDate) return `Ready since ${formatDay(r.availabilityDate)}`;
    return r.expectedBackDate ? `Expected ${formatDay(r.expectedBackDate)}` : '';
  }
}
