import { ChangeDetectionStrategy, Component, OnInit, computed, inject, input, output, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { ModalDialog } from '../../layout/modal-dialog/modal-dialog';
import { UserDto } from '../../../Models/interfaces';
import { UserService } from '../../../Services/user.service';
import { AdminCaller, ROLE_OPTIONS, canChangeRole, canSetPassword } from '../../../Helpers/user-admin-rules';

/** What the dialog edits: the profile part of a user, from the list or the details page */
export type EditableUser = Pick<UserDto, 'userId' | 'userName' | 'firstName' | 'lastName' | 'email' | 'role'>;

// Editing a user as an admin (#63), from Manage users and the user details page.
// The role rules (#48) disable what the admin may not change; the API still has the last
// word, and its reason shows in the dialog, which stays open. Closes with the saved user,
// or null when cancelled.
@Component({
  selector: 'app-edit-user-dialog',
  standalone: true,
  templateUrl: './edit-user-dialog.component.html',
  styleUrls: ['../../layout/confirm-dialog/confirm-dialog.component.css', './edit-user-dialog.component.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [ReactiveFormsModule],
})
export class EditUserDialogComponent extends ModalDialog<EditableUser | null> implements OnInit {
  private userService = inject(UserService);

  protected override readonly dismissed = null;
  protected override busy(): boolean {
    return this.saving();
  }

  readonly user = input.required<EditableUser>();
  readonly caller = input.required<AdminCaller>();
  readonly closed = output<EditableUser | null>();

  readonly roles = ROLE_OPTIONS;
  readonly saving = signal(false);
  readonly submitted = signal(false);
  readonly error = signal<string | null>(null);

  readonly mayChangeRole = computed(() => canChangeRole(this.caller(), this.user()));
  readonly maySetPassword = computed(() => canSetPassword(this.caller(), this.user()));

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

  invalid(name: 'userName' | 'email'): boolean {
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
    this.userService.updateUserAsAdmin(this.user().userId, body).subscribe({
      next: () => this.close({ ...this.user(), ...body, role: body.role ?? this.user().role } as EditableUser),
      error: (err) => {
        this.saving.set(false);
        this.error.set(err?.error?.errorMessages?.[0] ?? "The changes couldn't be saved.");
      },
    });
  }
}
