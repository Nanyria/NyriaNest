import {
  Component,
  OnInit,
  ChangeDetectionStrategy,
  DestroyRef,
  inject,
  HostListener,
} from '@angular/core';
import { AbstractControl, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HttpErrorResponse } from '@angular/common/http';
import { take } from 'rxjs';
import { ILoggedInUser } from '../../../Models/interfaces';
import { AuthService } from '../../../Services/auth.service';
import { UserService } from '../../../Services/user.service';
import { UserActionsService } from '../../../Services/user-actions.service';
import { ToastService } from '../../../Services/toast.service';
import { HasUnsavedChanges } from '../../../Services/unsaved-changes.guard';
import { DEFAULT_PROFILE_PICTURE } from '../../../Helpers/profile-pictures';
import {
  AccountRow,
  Card,
  FIRST_FIELD,
  LoadState,
  SectionId,
  buildEmailForm,
  buildPasswordForm,
  buildProfileForm,
  isSameEmail,
} from '../../../Helpers/user-settings';
import { PageTab, PageTabsComponent } from '../../layout/page-tabs/page-tabs.component';
import { SettingsProfileComponent } from './profile/settings-profile.component';
import { SettingsAccountComponent } from './account/settings-account.component';
import { SettingsDeleteComponent } from './delete/settings-delete.component';

// The user's own account: profile, email and password, each saved on its own
@Component({
  selector: 'app-user-settings',
  standalone: true,
  templateUrl: './user-settings-component.html',
  styleUrls: ['./user-settings-component.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [ReactiveFormsModule, RouterModule, PageTabsComponent, SettingsProfileComponent, SettingsAccountComponent, SettingsDeleteComponent],
})
export class UserSettingsComponent implements OnInit, HasUnsavedChanges {

  // Two pages on wider screens, /settings/profile and /settings/security, as tabs (the
  // shared page tabs) on the card's top edge. Phones show both on one page. Delete account
  // is on Security.
  readonly tabs: PageTab[] = [
    { label: 'Profile', icon: 'bi-person', route: '/settings/profile' },
    { label: 'Security', icon: 'bi-shield-lock', route: '/settings/security' },
  ];
  activeSection: SectionId = 'profile';
  private readonly destroyRef = inject(DestroyRef);

  loadState: LoadState = 'loading';
  userName = '';
  currentEmail = '';
  // What the profile card goes back to on Cancel
  private savedProfile = { firstName: '', lastName: '', bio: '' };

  // The picture (ProfilePictureComponent saves it as soon as it's chosen, outside the profile form)
  pictureUrl = DEFAULT_PROFILE_PICTURE;

  readonly profileForm = buildProfileForm();
  readonly emailForm = buildEmailForm();
  readonly passwordForm = buildPasswordForm();

  // Per card: a save is running, a save was tried, and what the API said went wrong
  saving: Record<Card, boolean> = { profile: false, email: false, password: false };
  submitted: Record<Card, boolean> = { profile: false, email: false, password: false };
  apiErrors: Record<Card, string[]> = { profile: [], email: [], password: [] };

  constructor(
    private userService: UserService,
    private userActionsService: UserActionsService,
    private authService: AuthService,
    private toast: ToastService,
    private route: ActivatedRoute,
    private router: Router,
  ) {}

  ngOnInit(): void {
    // The page follows the URL; switching between the two keeps this component (and edits)
    this.route.paramMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      const section = params.get('section');
      if (section !== 'profile' && section !== 'security') {
        this.router.navigate(['/settings/profile'], { replaceUrl: true });
        return;
      }
      const switched = section !== this.activeSection;
      this.activeSection = section;
      if (this.loadState === 'ready' && switched && !this.isPhone()) {
        window.scrollTo({ top: 0 });
      }
    });
    this.load();
  }

  // Phones show both sections on one page, so a link to Security scrolls down to it
  private showSectionOnPhone(): void {
    if (this.activeSection === 'security' && this.isPhone()) {
      document.getElementById('security')?.scrollIntoView({ block: 'start' });
    }
  }

  private isPhone(): boolean {
    return window.matchMedia('(max-width: 640px)').matches;
  }

  load(): void {
    this.loadState = 'loading';
    this.userService.getMe().subscribe({
      next: (response) => {
        if (!response?.isSuccess) {
          this.loadState = 'error';
          return;
        }
        const me = response.result;
        this.userName = me.userName;
        this.currentEmail = me.email;
        this.pictureUrl = me.profilePictureUrl || DEFAULT_PROFILE_PICTURE;
        this.savedProfile = {
          firstName: me.firstName ?? '',
          lastName: me.lastName ?? '',
          bio: me.bio ?? '',
        };
        this.profileForm.reset(this.savedProfile);
        this.loadState = 'ready';
        setTimeout(() => this.showSectionOnPhone());
      },
      error: () => (this.loadState = 'error'),
    });
  }

  // ---------- Profile picture: the child saves it; this keeps the topbar avatar in step ----------

  pictureSaved(url: string): void {
    this.updateCurrentUser({ profilePictureUrl: url });
  }

  // ---------- Profile: names and bio ----------

  saveProfile(): void {
    this.submitted.profile = true;
    if (this.profileForm.invalid) return;

    const { firstName, lastName, bio } = this.profileForm.getRawValue();
    const changes = {
      firstName: firstName.trim(),
      lastName: lastName.trim(),
      bio: bio.trim(),
    };
    this.save('profile', changes, () => {
      this.savedProfile = changes;
      this.profileForm.reset(changes);
      this.forgetLeftFields(this.profileForm);
      this.updateCurrentUser(changes);
      this.toast.success('Profile saved', 'person-check');
    });
  }

  // ---------- Account & security: closed rows, one form open at a time ----------

  openRow: AccountRow | null = null;

  toggleRow(row: AccountRow): void {
    if (this.openRow === row) {
      this.closeRow(row);
      return;
    }
    // Opening one closes the other, without keeping what was typed there
    if (this.openRow) this.clearRow(this.openRow);
    this.openRow = row;
    // Into the form, on its first field, once it's rendered
    setTimeout(() => document.getElementById(FIRST_FIELD[row])?.focus());
  }

  // Cancel, or after saving: close, clear, and put focus back on the row's Change button
  closeRow(row: AccountRow): void {
    this.clearRow(row);
    this.openRow = null;
    setTimeout(() => document.getElementById(`${row}-change`)?.focus());
  }

  private clearRow(row: AccountRow): void {
    this.submitted[row] = false;
    this.apiErrors[row] = [];
    const form = row === 'email' ? this.emailForm : this.passwordForm;
    form.reset();
    this.forgetLeftFields(form);
  }

  // ---------- Email ----------

  saveEmail(): void {
    this.submitted.email = true;
    if (this.emailForm.invalid || isSameEmail(this.emailForm.controls.email.value, this.currentEmail)) return;

    const email = this.emailForm.controls.email.value.trim();
    const currentPassword = this.emailForm.controls.currentPassword.value;
    this.save('email', { email, currentPassword }, () => {
      this.currentEmail = email;
      this.updateCurrentUser({ email });
      this.closeRow('email');
      this.toast.success('Email updated', 'envelope-check');
    });
  }

  // ---------- Password ----------

  savePassword(): void {
    this.submitted.password = true;
    if (this.passwordForm.invalid) return;

    const { currentPassword, newPassword } = this.passwordForm.getRawValue();
    this.save('password', { password: newPassword, currentPassword }, () => {
      this.closeRow('password');
      this.toast.success('Password updated', 'shield-check');
    });
  }

  // ---------- Shared ----------

  // Fields the user has moved on from to another field
  private leftFields = new Set<AbstractControl>();

  // Only moving to another field counts. Moving to a button doesn't: an error appearing
  // then would push the button down between press and release, and the click would be lost.
  // The button either saves (which shows every error) or closes the form.
  leftField(control: AbstractControl, event: FocusEvent): void {
    const next = event.relatedTarget as HTMLElement | null;
    if (next?.matches('input, textarea, select')) this.leftFields.add(control);
  }

  // Mistakes (a wrong format, a mismatch) show once the user has moved on to another
  // field; "this is empty" only after a save attempt, so passing through doesn't nag
  readonly showError = (card: Card, control: AbstractControl): boolean => {
    if (!control.invalid) return false;
    if (this.submitted[card]) return true;
    return this.leftFields.has(control) && !control.hasError('required');
  };

  // The same rule for the Profile section, as a function it can call
  readonly showProfileError = (control: AbstractControl): boolean => this.showError('profile', control);

  readonly hasLeft = (control: AbstractControl): boolean => this.leftFields.has(control);

  private forgetLeftFields(form: { controls: Record<string, AbstractControl> }): void {
    Object.values(form.controls).forEach((c) => this.leftFields.delete(c));
  }

  // Profile card's Cancel: back to what was last saved
  cancelProfile(): void {
    this.submitted.profile = false;
    this.apiErrors.profile = [];
    this.profileForm.reset(this.savedProfile);
    this.forgetLeftFields(this.profileForm);
  }

  // A closed row has nothing typed in it (closing clears it)
  hasUnsavedChanges(): boolean {
    return this.profileForm.dirty || this.emailForm.dirty || this.passwordForm.dirty;
  }

  // Closing or reloading the tab; the browser shows its own "Leave site?" question
  @HostListener('window:beforeunload', ['$event'])
  warnBeforeUnload(event: BeforeUnloadEvent): void {
    if (this.hasUnsavedChanges()) {
      event.preventDefault();
    }
  }

  private save(card: Card, payload: object, onSuccess: () => void): void {
    this.saving[card] = true;
    this.apiErrors[card] = [];
    this.userActionsService.updateUser(payload).subscribe({
      next: (response) => {
        this.saving[card] = false;
        this.submitted[card] = false;
        // A new password or email ends every session; the API sends this device a new token
        const token: string | undefined = response?.result?.token;
        if (token) this.authService.replaceToken(token);
        onSuccess();
      },
      // Show the API's reason, e.g. a wrong current password or an email that's taken
      error: (err: HttpErrorResponse) => {
        this.saving[card] = false;
        const messages: string[] = err?.error?.errorMessages ?? [];
        this.apiErrors[card] = messages.length
          ? messages
          : ["Your changes couldn't be saved. Please try again."];
      },
    });
  }

  // Keeps the topbar avatar and the stored user in step with what was saved
  private updateCurrentUser(changes: Partial<ILoggedInUser>): void {
    this.authService
      .getCurrentUser()
      .pipe(take(1))
      .subscribe((user) => {
        if (user) this.authService.setCurrentUser({ ...user, ...changes });
      });
  }
}
