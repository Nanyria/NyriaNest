import { ChangeDetectionStrategy, Component, effect, input, output } from '@angular/core';
import { AbstractControl, ReactiveFormsModule } from '@angular/forms';
import { NgTemplateOutlet } from '@angular/common';
import { RouterLink } from '@angular/router';
import { PASSWORD_RULES } from '../../../../Helpers/password-rules';
import { AccountRow, Card, EmailForm, PasswordForm, isSameEmail } from '../../../../Helpers/user-settings';

// Settings' Account & security section: email and password as closed rows; Change opens
// the row's form in place, one at a time. The host is the section; Settings keeps the
// forms, which row is open, the saves and the unsaved-changes check.
@Component({
  selector: 'section[app-settings-account]',
  standalone: true,
  templateUrl: './settings-account.component.html',
  styleUrls: ['../settings-shared.css', './settings-account.component.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [ReactiveFormsModule, NgTemplateOutlet, RouterLink],
})
export class SettingsAccountComponent {
  readonly emailForm = input.required<EmailForm>();
  readonly passwordForm = input.required<PasswordForm>();
  readonly currentEmail = input.required<string>();
  readonly openRow = input.required<AccountRow | null>();
  // Per card: a save is running, a save was tried, and what the API said went wrong
  readonly saving = input.required<Record<Card, boolean>>();
  readonly submitted = input.required<Record<Card, boolean>>();
  readonly apiErrors = input.required<Record<Card, string[]>>();
  // Settings decides when a field's error shows (after leaving it, or after a save attempt)
  readonly showError = input.required<(card: Card, control: AbstractControl) => boolean>();
  readonly hasLeft = input.required<(control: AbstractControl) => boolean>();

  // Change (opens or closes the row), and Cancel
  readonly toggled = output<AccountRow>();
  readonly closed = output<AccountRow>();
  readonly saveEmail = output<void>();
  readonly savePassword = output<void>();
  readonly fieldLeft = output<{ control: AbstractControl; event: FocusEvent }>();

  readonly passwordRules = PASSWORD_RULES;
  // The rules card shows while the new password field has focus
  newPasswordFocused = false;

  constructor() {
    // Whenever a row opens or closes (Change, Cancel, a save), the rules card starts hidden:
    // a removed field doesn't always report losing focus
    effect(() => {
      this.openRow();
      this.newPasswordFocused = false;
    });
  }

  emailUnchanged(): boolean {
    return isSameEmail(this.emailForm().controls.email.value, this.currentEmail());
  }

  get newPassword(): string {
    return this.passwordForm().controls.newPassword.value;
  }

  // The rules pop up while typing; after leaving the field, the error names what's missing
  get missingPasswordRules(): string {
    return this.passwordRules
      .filter((rule) => !rule.test(this.newPassword))
      .map((rule) => rule.label.toLowerCase())
      .join(', ');
  }
}
