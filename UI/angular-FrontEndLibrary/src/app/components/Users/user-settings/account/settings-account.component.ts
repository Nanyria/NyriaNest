import { ChangeDetectionStrategy, Component, input, output, signal } from '@angular/core';
import { ChangeEmailDialogComponent } from '../email/change-email-dialog.component';
import { ChangePasswordDialogComponent } from '../password/change-password-dialog.component';
import { DeleteAccountDialogComponent } from '../delete/delete-account-dialog.component';

type AccountDialog = 'email' | 'password' | 'delete';

// Settings' Account & security section: email and password as rows, and Delete account.
// Each opens its dialog (#90), which saves by itself. The host is the section; Settings is
// told what changed, for the topbar and the toast.
@Component({
  selector: 'section[app-settings-account]',
  standalone: true,
  templateUrl: './settings-account.component.html',
  styleUrls: ['../settings-shared.css', './settings-account.component.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [ChangeEmailDialogComponent, ChangePasswordDialogComponent, DeleteAccountDialogComponent],
})
export class SettingsAccountComponent {
  readonly currentEmail = input.required<string>();
  // The email the dialog saved, and that the password was changed
  readonly emailChanged = output<string>();
  readonly passwordChanged = output<void>();

  // Which dialog is open
  readonly open = signal<AccountDialog | null>(null);

  emailClosed(email: string | null): void {
    this.open.set(null);
    if (email) this.emailChanged.emit(email);
  }

  passwordClosed(saved: boolean): void {
    this.open.set(null);
    if (saved) this.passwordChanged.emit();
  }
}
