import { ChangeDetectionStrategy, Component, inject, output, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { ModalDialog } from '../../../layout/modal-dialog/modal-dialog';
import { AuthService } from '../../../../Services/auth.service';
import { UserActionsService } from '../../../../Services/user-actions.service';
import { ToastService } from '../../../../Services/toast.service';

// Settings' Delete account dialog (#90), opened from its row under Account & security.
// Says what's removed and what stays as "Deleted user", and asks for the password: typing it
// is the confirmation. The API's reason (a wrong password, a SuperAdmin) shows in the dialog,
// which stays open. Once deleted the token is dead: it logs out and goes to the start page.
// Closes with true when the account was deleted, false when cancelled.
@Component({
  selector: 'app-delete-account-dialog',
  standalone: true,
  templateUrl: './delete-account-dialog.component.html',
  styleUrls: ['../../../layout/confirm-dialog/confirm-dialog.component.css', '../settings-dialog.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [ReactiveFormsModule],
})
export class DeleteAccountDialogComponent extends ModalDialog<boolean> {
  private readonly userActions = inject(UserActionsService);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);

  readonly closed = output<boolean>();
  protected override readonly dismissed = false;
  protected override busy(): boolean {
    return this.deleting();
  }

  // A form group, so Angular handles the submit (a bare form would reload the page)
  readonly form = new FormGroup({
    password: new FormControl('', { nonNullable: true, validators: Validators.required }),
  });
  readonly password = this.form.controls.password;
  readonly submitted = signal(false);
  readonly deleting = signal(false);
  readonly errors = signal<string[]>([]);

  delete(): void {
    this.submitted.set(true);
    if (this.password.invalid || this.deleting()) return;

    this.deleting.set(true);
    this.errors.set([]);
    this.userActions.deleteMyAccount(this.password.value).subscribe({
      next: () => {
        // The token no longer works: log out as the topbar's Log out does
        this.auth.logout();
        this.close(true);
        this.router.navigate(['']);
        this.toast.success('Your account was deleted', 'trash');
      },
      error: (err: HttpErrorResponse) => {
        this.deleting.set(false);
        const messages: string[] = err?.error?.errorMessages ?? [];
        this.errors.set(messages.length ? messages : ["Your account couldn't be deleted. Please try again."]);
      },
    });
  }
}
