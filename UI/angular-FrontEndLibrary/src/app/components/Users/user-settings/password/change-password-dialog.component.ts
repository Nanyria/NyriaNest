import { ChangeDetectionStrategy, Component, inject, input, output, signal } from '@angular/core';
import { AbstractControl, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { ModalDialog } from '../../../layout/modal-dialog/modal-dialog';
import { AuthService } from '../../../../Services/auth.service';
import { UserActionsService } from '../../../../Services/user-actions.service';
import { PASSWORD_RULES } from '../../../../Helpers/password-rules';
import { buildPasswordForm } from '../../../../Helpers/user-settings';

// Settings' Change password dialog (#90), opened from the Password row under Account & security.
// Asks for the current password and the new one twice; the rules pop up under the new password
// while typing. The API's reason (a wrong current password) shows in the dialog, which stays
// open. A new password ends every session, so the API sends this device a new token.
// Closes with true when saved, false when cancelled.
@Component({
  selector: 'app-change-password-dialog',
  standalone: true,
  templateUrl: './change-password-dialog.component.html',
  styleUrls: [
    '../../../layout/confirm-dialog/confirm-dialog.component.css',
    '../settings-dialog.css',
    './change-password-dialog.component.css',
  ],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [ReactiveFormsModule, RouterLink],
})
export class ChangePasswordDialogComponent extends ModalDialog<boolean> {
  private readonly userActions = inject(UserActionsService);
  private readonly auth = inject(AuthService);

  // For "Forgot password?": the reset page with the email filled in
  readonly currentEmail = input.required<string>();
  readonly closed = output<boolean>();
  protected override readonly dismissed = false;
  protected override busy(): boolean {
    return this.saving();
  }

  readonly form = buildPasswordForm();
  readonly passwordRules = PASSWORD_RULES;
  readonly submitted = signal(false);
  readonly saving = signal(false);
  readonly errors = signal<string[]>([]);
  // The rules card shows while the new password field has focus
  newPasswordFocused = false;

  // As in the admin's edit dialog: errors show once Save has been pressed
  invalid(control: AbstractControl): boolean {
    return this.submitted() && control.invalid;
  }

  get newPassword(): string {
    return this.form.controls.newPassword.value;
  }

  // After a save attempt, the error names what's still missing
  get missingPasswordRules(): string {
    return this.passwordRules
      .filter((rule) => !rule.test(this.newPassword))
      .map((rule) => rule.label.toLowerCase())
      .join(', ');
  }

  save(): void {
    this.submitted.set(true);
    if (this.form.invalid || this.saving()) return;

    const { currentPassword, newPassword } = this.form.getRawValue();
    this.saving.set(true);
    this.errors.set([]);
    this.userActions.updateUser({ password: newPassword, currentPassword }).subscribe({
      next: (response) => {
        const token: string | undefined = response?.result?.token;
        if (token) this.auth.replaceToken(token);
        this.close(true);
      },
      error: (err: HttpErrorResponse) => {
        this.saving.set(false);
        const messages: string[] = err?.error?.errorMessages ?? [];
        this.errors.set(messages.length ? messages : ["Your password couldn't be changed. Please try again."]);
      },
    });
  }
}
