import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  OnInit,
  afterNextRender,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { AbstractControl, FormControl, FormGroup, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { MyLoan } from '../../../Models/interfaces';
import { UserActionsService } from '../../../Services/user-actions.service';
import { dateOnly, formatDay, todayIso } from '../../../Helpers/loan-dates';
import { isWaitingForOwner } from '../../../Helpers/my-loans';

// "yyyy-MM-dd" strings compare correctly as text
const between = (min: () => string, max: () => string) => (c: AbstractControl): ValidationErrors | null =>
  c.value && (c.value < min() || c.value > max()) ? { outOfRange: true } : null;

// Tell a friend I've given their book back (#85 10d): a date, then the owner confirms.
// Reporting again changes the date. Same card as the owner's loan dialog.
// Opened by rendering it; tells the page it closed through "closed" (true = saved).
@Component({
  selector: 'app-report-return-dialog',
  standalone: true,
  templateUrl: './report-return-dialog.component.html',
  // The card is the confirm dialog's; the fields are the theme's nn-dialog__ classes
  styleUrls: ['../../layout/confirm-dialog/confirm-dialog.component.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [ReactiveFormsModule],
})
export class ReportReturnDialogComponent implements OnInit {
  private userActions = inject(UserActionsService);
  private dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  readonly loan = input.required<MyLoan>();
  readonly closed = output<boolean>();

  readonly today = todayIso();
  readonly saving = signal(false);
  readonly submitted = signal(false);
  readonly error = signal<string | null>(null); // the API's message, e.g. a 400

  // The value and the "not before borrowing" rule are set in ngOnInit: the loan
  // input isn't there yet when the control is created (NG0950)
  readonly returnedOn = new FormControl(this.today, { nonNullable: true, validators: [Validators.required] });
  // Bound with [formGroup] so (ngSubmit) fires and the browser's own submit is stopped
  readonly form = new FormGroup({ returnedOn: this.returnedOn });

  constructor() {
    afterNextRender(() => this.dialog().nativeElement.showModal());
  }

  ngOnInit(): void {
    const reported = this.loan().reportedReturnedDate;
    if (reported) this.returnedOn.setValue(dateOnly(reported));
    this.returnedOn.addValidators(between(() => this.borrowedOnDay(), () => this.today));
    this.returnedOn.updateValueAndValidity();
  }

  /** Already reported: this changes the date */
  isChange(): boolean {
    return isWaitingForOwner(this.loan());
  }

  /** The day I borrowed it, the earliest it can have gone back */
  borrowedOnDay(): string {
    return dateOnly(this.loan().checkOutDate);
  }

  borrowedOnText(): string {
    return formatDay(this.loan().checkOutDate);
  }

  save(): void {
    this.submitted.set(true);
    this.error.set(null);
    if (this.returnedOn.invalid) return;

    this.saving.set(true);
    this.userActions.reportReturned(this.loan().bookId, this.returnedOn.value).subscribe({
      next: (res) => {
        if (res.isSuccess) {
          this.close(true);
          return;
        }
        this.saving.set(false);
        this.error.set(res.errorMessages?.[0] ?? "Couldn't report the return. Try again.");
      },
      error: (err) => {
        this.saving.set(false);
        this.error.set(err?.error?.errorMessages?.[0] ?? "Couldn't report the return. Try again.");
      },
    });
  }

  // Tells the page once, however the dialog was closed (button, Esc, backdrop)
  private finished = false;

  close(saved: boolean): void {
    if (this.finished) return;
    this.finished = true;
    const dialog = this.dialog().nativeElement;
    if (dialog.open) dialog.close();
    this.closed.emit(saved);
  }

  // Esc closes the native dialog by itself, before any button is pressed
  onNativeClose(): void {
    this.close(false);
  }

  // The content fills the dialog, so a click on the dialog itself is the backdrop
  onClick(event: MouseEvent): void {
    if (event.target === this.dialog().nativeElement && !this.saving()) this.close(false);
  }
}
