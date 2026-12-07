import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { UserDto } from '../../../Models/interfaces';
import { UserService } from '../../../Services/user.service';
import { ConfirmService } from '../../../Services/confirm.service';
import { ToastService } from '../../../Services/toast.service';
import { AuthService } from '../../../Services/auth.service';
import { PagerComponent } from '../../layout/pager/pager.component';
import { MenuDirective } from '../../layout/menu/menu.directive';
import { FilterBarComponent, FilterDef, FilterOption } from '../../layout/filter-bar/filter-bar.component';
import { EditUserDialogComponent, EditableUser } from '../edit-user-dialog/edit-user-dialog.component';
import { matchesText, readChoice, readNumber } from '../../../Helpers/list-query';
import {
  AdminCaller,
  ROLE_OPTIONS,
  canDeleteUser,
  canEditUser,
  notAllowedReason,
  roleIcon,
  roleLabel,
} from '../../../Helpers/user-admin-rules';

type ViewState = { kind: 'loading' } | { kind: 'error' } | { kind: 'ready'; users: UserDto[] };

const PAGE_SIZE = 10;
const SORTS = ['nameAsc', 'nameDesc'] as const;

// Manage users (#63): every account, searched, filtered by role and paged in the browser
// (the API returns them all). Search, role, sort and page live in the URL like Manage books.
// A user's name opens their details page; Edit and Delete follow the role rules (#48).
@Component({
  selector: 'app-manage-users',
  standalone: true,
  templateUrl: './manage-users.component.html',
  styleUrls: ['./manage-users.component.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [RouterLink, PagerComponent, MenuDirective, FilterBarComponent, EditUserDialogComponent],
  host: { class: 'nn-compact' },
})
export class ManageUsersComponent {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private userService = inject(UserService);
  private confirmDialog = inject(ConfirmService);
  private toast = inject(ToastService);
  private auth = inject(AuthService);

  readonly caller: AdminCaller = { userId: this.auth.getUserId(), isSuperAdmin: this.auth.isSuperAdminFromToken() };

  readonly state = signal<ViewState>({ kind: 'loading' });
  readonly actionError = signal<string | null>(null);
  readonly editing = signal<UserDto | null>(null);

  readonly sortOptions: FilterOption[] = [
    { value: 'nameAsc', label: 'Name A → Z' },
    { value: 'nameDesc', label: 'Name Z → A' },
  ];
  readonly filterDefs: FilterDef[] = [
    { key: 'role', label: 'Role', allLabel: 'Any role', kind: 'choices', options: ROLE_OPTIONS.map((r) => ({ value: r.value, label: r.label })) },
  ];

  private readonly params = toSignal(this.route.queryParamMap);

  // The users that match the URL, sorted; the page shows one slice of them
  readonly matching = computed(() => {
    const s = this.state();
    const p = this.params();
    if (s.kind !== 'ready' || !p) return [];
    const q = p.get('q');
    const role = readChoice(p, 'role', ROLE_OPTIONS.map((r) => r.value));
    const sort = readChoice(p, 'sort', SORTS, 'nameAsc');
    const rows = s.users.filter(
      (u) => (!role || u.role === role) && matchesText(q, u.userName, u.firstName, u.lastName, u.email, this.fullName(u)),
    );
    rows.sort((a, b) => this.sortName(a).localeCompare(this.sortName(b)));
    return sort === 'nameDesc' ? rows.reverse() : rows;
  });

  readonly page = computed(() => {
    const total = this.matching().length;
    const last = Math.max(1, Math.ceil(total / PAGE_SIZE));
    const page = Math.min(Math.max(1, readNumber(this.params()!, 'page') ?? 1), last);
    return { page, pageSize: PAGE_SIZE, totalCount: total, items: this.matching().slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE) };
  });

  readonly allCount = computed(() => {
    const s = this.state();
    return s.kind === 'ready' ? s.users.length : null;
  });

  readonly hasFilters = computed(() => {
    const p = this.params();
    return !!p && (p.has('q') || p.has('role'));
  });

  readonly roleLabel = roleLabel;
  readonly roleIcon = roleIcon;

  constructor() {
    this.load();
  }

  load() {
    this.state.set({ kind: 'loading' });
    this.userService.getAllUsers().subscribe({
      next: (res) => this.state.set({ kind: 'ready', users: res.result ?? [] }),
      error: () => this.state.set({ kind: 'error' }),
    });
  }

  fullName(u: UserDto): string {
    return [u.firstName, u.lastName].filter(Boolean).join(' ');
  }

  private sortName(u: UserDto): string {
    return (this.fullName(u) || u.userName).toLowerCase();
  }

  mayEdit(u: UserDto): boolean {
    return canEditUser(this.caller, u);
  }

  mayDelete(u: UserDto): boolean {
    return canDeleteUser(this.caller, u);
  }

  notAllowed(): string {
    return notAllowedReason(this.caller);
  }

  goToPage(page: number) {
    this.router.navigate([], { relativeTo: this.route, queryParams: { page: page === 1 ? null : page }, queryParamsHandling: 'merge' });
  }

  clearAll() {
    this.router.navigate([], { relativeTo: this.route, queryParams: {} });
  }

  edit(u: UserDto) {
    this.actionError.set(null);
    this.editing.set(u);
  }

  onEditClosed(saved: EditableUser | null) {
    this.editing.set(null);
    if (!saved) return;
    this.toast.success(`${saved.userName} is updated.`);
    this.load();
  }

  // Deleting can't be undone and removes the user's loans, reservations and reviews, so it asks first
  async delete(u: UserDto) {
    this.actionError.set(null);
    const confirmed = await this.confirmDialog.confirm({
      title: `Delete ${this.fullName(u) || u.userName}?`,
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
        this.load();
      },
      // The API says why, e.g. that an Admin can't delete another admin
      error: (err) => this.actionError.set(err?.error?.errorMessages?.[0] ?? "The user couldn't be deleted."),
    });
  }
}
