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
import { addDays, dateOnly, formatDay } from '../../../Helpers/loan-dates';

// "yyyy-MM-dd" strings compare correctly as text
const after = (min: () => string) => (c: AbstractControl): ValidationErrors | null =>
  c.value && c.value <= min() ? { tooEarly: true } : null;

// Request an extension of a friend's book (#149): a day after the current due date, no upper
// limit; the owner approves or declines. Requesting again replaces the date.
// Same card as the Report returned dialog. Tells the page it closed through "closed"
// (the requested day, or null when cancelled).
@Component({
  selector: 'app-extend-loan-dialog',
  standalone: true,
  templateUrl: './extend-loan-dialog.component.html',
  // The card is the confirm dialog's; the fields are the theme's nn-dialog__ classes
  styleUrls: ['../../layout/confirm-dialog/confirm-dialog.component.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [ReactiveFormsModule],
})
export class ExtendLoanDialogComponent implements OnInit {
  private userActions = inject(UserActionsService);
  private dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  readonly loan = input.required<MyLoan>();
  readonly closed = output<string | null>();

  readonly saving = signal(false);
  readonly submitted = signal(false);
  readonly error = signal<string | null>(null); // the API's message, e.g. a 400

  // The value and the "after the due date" rule are set in ngOnInit: the loan
  // input isn't there yet when the control is created (NG0950)
  readonly dueDate = new FormControl('', { nonNullable: true, validators: [Validators.required] });
  // Bound with [formGroup] so (ngSubmit) fires and the browser's own submit is stopped
  readonly form = new FormGroup({ dueDate: this.dueDate });

  constructor() {
    afterNextRender(() => this.dialog().nativeElement.showModal());
  }

  ngOnInit(): void {
    // The earlier requested day, or two weeks after the current due date
    const requested = this.loan().requestedDueDate;
    this.dueDate.setValue(requested ? dateOnly(requested) : addDays(this.currentDueDay(), 14));
    this.dueDate.addValidators(after(() => this.currentDueDay()));
    this.dueDate.updateValueAndValidity();
  }

  /** Already requested: this changes the date */
  isChange(): boolean {
    return !!this.loan().requestedDueDate;
  }

  currentDueDay(): string {
    return dateOnly(this.loan().returnDate);
  }

  /** The earliest day that can be picked */
  firstDay(): string {
    return addDays(this.currentDueDay(), 1);
  }

  currentDueText(): string {
    return formatDay(this.loan().returnDate);
  }

  save(): void {
    this.submitted.set(true);
    this.error.set(null);
    if (this.dueDate.invalid) return;

    this.saving.set(true);
    const day = this.dueDate.value;
    this.userActions.requestExtension(this.loan().bookId, day).subscribe({
      next: (res) => {
        if (res.isSuccess) {
          this.close(day);
          return;
        }
        this.saving.set(false);
        this.error.set(res.errorMessages?.[0] ?? "Couldn't send the request. Try again.");
      },
      error: (err) => {
        this.saving.set(false);
        this.error.set(err?.error?.errorMessages?.[0] ?? "Couldn't send the request. Try again.");
      },
    });
  }

  // Tells the page once, however the dialog was closed (button, Esc, backdrop)
  private finished = false;

  close(requested: string | null): void {
    if (this.finished) return;
    this.finished = true;
    const dialog = this.dialog().nativeElement;
    if (dialog.open) dialog.close();
    this.closed.emit(requested);
  }

  // Esc closes the native dialog by itself, before any button is pressed
  onNativeClose(): void {
    this.close(null);
  }

  // The content fills the dialog, so a click on the dialog itself is the backdrop
  onClick(event: MouseEvent): void {
    if (event.target === this.dialog().nativeElement && !this.saving()) this.close(null);
  }
}
