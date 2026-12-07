import { ChangeDetectionStrategy, Component, OnInit, computed, inject, input, output, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { ModalDialog } from '../../layout/modal-dialog/modal-dialog';
import { CreateAdminUserDto, UserDto } from '../../../Models/interfaces';
import { UserService } from '../../../Services/user.service';
import { ADMIN_ROLE_OPTIONS, AdminCaller, ROLE_OPTIONS, canChangeRole, canSetPassword } from '../../../Helpers/user-admin-rules';

/** What the dialog edits: the profile part of a user, from the list or the details page */
export type EditableUser = Pick<UserDto, 'userId' | 'userName' | 'firstName' | 'lastName' | 'email' | 'role'>;

// Editing a user as an admin (#63), from Manage users and the user details page.
// The role rules (#48) disable what the admin may not change; the API still has the last
// word, and its reason shows in the dialog, which stays open. Closes with the saved user,
// or null when cancelled.
// Without a user it creates an admin instead (#127). Only a SuperAdmin gets there, so every
// field is open, and it closes with the new user.
@Component({
  selector: 'app-user-form-dialog',
  standalone: true,
  templateUrl: './user-form-dialog.component.html',
  styleUrls: ['../../layout/confirm-dialog/confirm-dialog.component.css', './user-form-dialog.component.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [ReactiveFormsModule],
})
export class UserFormDialogComponent extends ModalDialog<EditableUser | null> implements OnInit {
  private userService = inject(UserService);

  protected override readonly dismissed = null;
  protected override busy(): boolean {
    return this.saving();
  }

  readonly user = input<EditableUser | null>(null);
  readonly caller = input.required<AdminCaller>();
  readonly closed = output<EditableUser | null>();

  readonly isCreate = computed(() => !this.user());
  readonly roles = computed(() => (this.isCreate() ? ADMIN_ROLE_OPTIONS : ROLE_OPTIONS));
  readonly saving = signal(false);
  readonly submitted = signal(false);
  readonly error = signal<string | null>(null);

  readonly mayChangeRole = computed(() => {
    const u = this.user();
    return !u || canChangeRole(this.caller(), u);
  });
  readonly maySetPassword = computed(() => {
    const u = this.user();
    return !u || canSetPassword(this.caller(), u);
  });

  readonly form = new FormGroup({
    userName: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    firstName: new FormControl('', { nonNullable: true }),
    lastName: new FormControl('', { nonNullable: true }),
    email: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.email] }),
    role: new FormControl('User', { nonNullable: true }),
    password: new FormControl('', { nonNullable: true }),
  });

  ngOnInit(): void {
    const u = this.user();
    if (!u) {
      // The API requires these for a new admin; editing leaves them as they are
      for (const name of ['firstName', 'lastName', 'password'] as const) {
        this.form.controls[name].addValidators(Validators.required);
      }
      this.form.reset({ role: 'Admin' });
      return;
    }
    this.form.reset({
      userName: u.userName,
      firstName: u.firstName ?? '',
      lastName: u.lastName ?? '',
      email: u.email,
      role: u.role,
      password: '',
    });
    if (!this.mayChangeRole()) this.form.controls.role.disable();
    if (!this.maySetPassword()) this.form.controls.password.disable();
  }

  invalid(name: 'userName' | 'firstName' | 'lastName' | 'email' | 'password'): boolean {
    return this.submitted() && this.form.controls[name].invalid;
  }

  save(): void {
    this.submitted.set(true);
    this.error.set(null);
    if (this.form.invalid) return;

    // Disabled fields aren't in value, so the role and password only go when allowed
    const v = this.form.value;
    const body = {
      userName: v.userName?.trim(),
      firstName: v.firstName?.trim(),
      lastName: v.lastName?.trim(),
      email: v.email?.trim(),
      role: v.role,
      password: v.password?.trim() || undefined,
    };

    this.saving.set(true);
    const u = this.user();
    if (!u) {
      // Every field is required when creating, so a valid form has them all
      const created = { ...body, password: v.password } as CreateAdminUserDto;
      this.userService.createAdminUser(created).subscribe({
        next: (res) => this.close(res.result),
        error: (err) => this.fail(err, "The admin couldn't be created."),
      });
      return;
    }
    this.userService.updateUserAsAdmin(u.userId, body).subscribe({
      next: () => this.close({ ...u, ...body, role: body.role ?? u.role } as EditableUser),
      error: (err) => this.fail(err, "The changes couldn't be saved."),
    });
  }

  private fail(err: any, fallback: string): void {
    this.saving.set(false);
    this.error.set(err?.error?.errorMessages?.[0] ?? fallback);
  }
}
