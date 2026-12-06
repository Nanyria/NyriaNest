import {
  ChangeDetectionStrategy,
  Component,
  input,
  output,
  signal,
} from '@angular/core';
import { AbstractControl, FormControl, FormGroup, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { addMonths, todayIso } from '../../../Helpers/loan-dates';
import { ModalDialog } from '../../layout/modal-dialog/modal-dialog';

// Lending a book to a friend who asked for it (#133): the owner picks the due date,
// today + 1 month to start with, today at the earliest. Only asks: the request row
// sends the answer, so its toast and reload stay in one place.
// Tells the row through "closed": the due date ("yyyy-MM-dd"), or null if cancelled.
@Component({
  selector: 'app-lend-request-dialog',
  standalone: true,
  templateUrl: './lend-request-dialog.component.html',
  // The card is the confirm dialog's; the fields are the theme's nn-dialog__ classes
  styleUrls: ['../../layout/confirm-dialog/confirm-dialog.component.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [ReactiveFormsModule],
})
export class LendRequestDialogComponent extends ModalDialog<string | null> {
  protected override readonly dismissed = null;


  readonly bookTitle = input.required<string>();
  readonly borrowerName = input.required<string>();
  /** Text about the others who asked for it, e.g. "Bo keeps waiting; …" */
  readonly othersText = input('');
  readonly closed = output<string | null>();

  readonly today = todayIso();
  readonly submitted = signal(false);

  // "yyyy-MM-dd" strings compare correctly as text
  readonly dueOn = new FormControl(addMonths(this.today, 1), {
    nonNullable: true,
    validators: [
      Validators.required,
      (c: AbstractControl): ValidationErrors | null => (c.value && c.value < this.today ? { tooEarly: true } : null),
    ],
  });
  // Bound with [formGroup] so (ngSubmit) fires and the browser's own submit is stopped
  readonly form = new FormGroup({ dueOn: this.dueOn });

  save(): void {
    this.submitted.set(true);
    if (this.dueOn.invalid) return;
    this.close(this.dueOn.value);
  }
}
