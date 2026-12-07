import { ChangeDetectionStrategy, Component, OnInit, inject, input, output, signal } from '@angular/core';
import { AbstractControl, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { ModalDialog } from '../../../layout/modal-dialog/modal-dialog';
import { AuthService } from '../../../../Services/auth.service';
import { UserActionsService } from '../../../../Services/user-actions.service';
import { buildEmailForm, isSameEmail } from '../../../../Helpers/user-settings';

// Settings' Change email dialog (#90), opened from the Email row under Account & security.
// Asks for the new address and the current password. The API's reason (a wrong password,
// an address that's taken) shows in the dialog, which stays open. A new email ends every
// session, so the API sends this device a new token. Closes with the new email, or null
// when cancelled.
@Component({
  selector: 'app-change-email-dialog',
  standalone: true,
  templateUrl: './change-email-dialog.component.html',
  styleUrls: ['../../../layout/confirm-dialog/confirm-dialog.component.css', '../settings-dialog.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [ReactiveFormsModule, RouterLink],
})
export class ChangeEmailDialogComponent extends ModalDialog<string | null> implements OnInit {
  private readonly userActions = inject(UserActionsService);
  private readonly auth = inject(AuthService);

  readonly currentEmail = input.required<string>();
  readonly closed = output<string | null>();
  protected override readonly dismissed = null;
  protected override busy(): boolean {
    return this.saving();
  }

  readonly form = buildEmailForm();
  readonly submitted = signal(false);
  readonly saving = signal(false);
  readonly errors = signal<string[]>([]);

  // The field starts with the current email, to edit rather than type from scratch
  ngOnInit(): void {
    this.form.controls.email.setValue(this.currentEmail());
  }

  // As in the admin's edit dialog: errors show once Save has been pressed
  invalid(control: AbstractControl): boolean {
    return this.submitted() && control.invalid;
  }

  unchanged(): boolean {
    return isSameEmail(this.form.controls.email.value, this.currentEmail());
  }

  save(): void {
    this.submitted.set(true);
    if (this.form.invalid || this.unchanged() || this.saving()) return;

    const email = this.form.controls.email.value.trim();
    const currentPassword = this.form.controls.currentPassword.value;
    this.saving.set(true);
    this.errors.set([]);
    this.userActions.updateUser({ email, currentPassword }).subscribe({
      next: (response) => {
        const token: string | undefined = response?.result?.token;
        if (token) this.auth.replaceToken(token);
        this.close(email);
      },
      error: (err: HttpErrorResponse) => {
        this.saving.set(false);
        const messages: string[] = err?.error?.errorMessages ?? [];
        this.errors.set(messages.length ? messages : ["Your email couldn't be changed. Please try again."]);
      },
    });
  }
}
