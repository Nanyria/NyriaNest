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
  LoadState,
  SECTIONS,
  SectionId,
  buildProfileForm,
} from '../../../Helpers/user-settings';
import { PageTab, PageTabsComponent } from '../../layout/page-tabs/page-tabs.component';
import { SettingsProfileComponent } from './profile/settings-profile.component';
import { SettingsAccountComponent } from './account/settings-account.component';
import { SettingsNotificationsComponent } from './notifications/settings-notifications.component';

// The user's own account: profile, email and password, each saved on its own
@Component({
  selector: 'app-user-settings',
  standalone: true,
  templateUrl: './user-settings-component.html',
  styleUrls: ['./user-settings-component.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [
    ReactiveFormsModule,
    RouterModule,
    PageTabsComponent,
    SettingsProfileComponent,
    SettingsAccountComponent,
    SettingsNotificationsComponent,
  ],
})
export class UserSettingsComponent implements OnInit, HasUnsavedChanges {

  // Three pages on wider screens, /settings/profile, /settings/security and
  // /settings/notifications (#189), as tabs (the shared page tabs) on the card's top edge.
  // Phones show them all on one page. Delete account is a row under Account & security.
  readonly tabs: PageTab[] = [
    { label: 'Profile', icon: 'bi-person', route: '/settings/profile' },
    { label: 'Security', icon: 'bi-shield-lock', route: '/settings/security' },
    { label: 'Notifications', icon: 'bi-bell', route: '/settings/notifications' },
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

  // The profile card: a save is running, a save was tried, and what the API said went wrong
  saving = false;
  submitted = false;
  apiErrors: string[] = [];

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
      if (!SECTIONS.includes(section as SectionId)) {
        this.router.navigate(['/settings/profile'], { replaceUrl: true });
        return;
      }
      const switched = section !== this.activeSection;
      this.activeSection = section as SectionId;
      if (this.loadState === 'ready' && switched && !this.isPhone()) {
        window.scrollTo({ top: 0 });
      }
    });
    this.load();
  }

  // Phones show every section on one page, so a link to a later one scrolls down to it. Also
  // when the Notifications card has loaded its switches, which makes the page longer.
  showSectionOnPhone(): void {
    if (this.activeSection !== 'profile' && this.isPhone()) {
      document.getElementById(this.activeSection)?.scrollIntoView({ block: 'start' });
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
    this.submitted = true;
    if (this.profileForm.invalid) return;

    const { firstName, lastName, bio } = this.profileForm.getRawValue();
    const changes = {
      firstName: firstName.trim(),
      lastName: lastName.trim(),
      bio: bio.trim(),
    };
    this.save(changes, () => {
      this.savedProfile = changes;
      this.profileForm.reset(changes);
      this.forgetLeftFields(this.profileForm);
      this.updateCurrentUser(changes);
      this.toast.success('Profile saved', 'person-check');
    });
  }

  // ---------- Account & security: the dialogs save by themselves (#90) ----------

  // The Change email dialog saved it (#90)
  emailChanged(email: string): void {
    this.currentEmail = email;
    this.updateCurrentUser({ email });
    this.toast.success('Email updated', 'envelope-check');
  }

  // The Change password dialog saved it (#90)
  passwordChanged(): void {
    this.toast.success('Password updated', 'shield-check');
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
  readonly showProfileError = (control: AbstractControl): boolean => {
    if (!control.invalid) return false;
    if (this.submitted) return true;
    return this.leftFields.has(control) && !control.hasError('required');
  };

  private forgetLeftFields(form: { controls: Record<string, AbstractControl> }): void {
    Object.values(form.controls).forEach((c) => this.leftFields.delete(c));
  }

  // Profile card's Cancel: back to what was last saved
  cancelProfile(): void {
    this.submitted = false;
    this.apiErrors = [];
    this.profileForm.reset(this.savedProfile);
    this.forgetLeftFields(this.profileForm);
  }

  // Only the profile card keeps typed changes; the dialogs are closed by leaving
  hasUnsavedChanges(): boolean {
    return this.profileForm.dirty;
  }

  // Closing or reloading the tab; the browser shows its own "Leave site?" question
  @HostListener('window:beforeunload', ['$event'])
  warnBeforeUnload(event: BeforeUnloadEvent): void {
    if (this.hasUnsavedChanges()) {
      event.preventDefault();
    }
  }

  private save(payload: object, onSuccess: () => void): void {
    this.saving = true;
    this.apiErrors = [];
    this.userActionsService.updateUser(payload).subscribe({
      next: () => {
        this.saving = false;
        this.submitted = false;
        onSuccess();
      },
      // Show the API's reason
      error: (err: HttpErrorResponse) => {
        this.saving = false;
        const messages: string[] = err?.error?.errorMessages ?? [];
        this.apiErrors = messages.length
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
