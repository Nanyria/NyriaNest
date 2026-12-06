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
import { Observable } from 'rxjs';
import { MyBook } from '../../../Models/interfaces';
import { MyBooksService } from '../../../Services/my-books.service';
import { addMonths, dateOnly, formatDay, todayIso } from '../../../Helpers/loan-dates';
import { isReturnToConfirm } from '../../../Helpers/owned-books';

// due-date (#133): move the due date of a book that is lent out
// extension (#149): approve the friend's extension request, the due date starting at the requested day
export type LoanDialogMode = 'lend' | 'return' | 'due-date' | 'extension';

// "yyyy-MM-dd" strings compare correctly as text
const notAfter = (max: () => string) => (c: AbstractControl): ValidationErrors | null =>
  c.value && c.value > max() ? { tooLate: true } : null;
const notBefore = (min: () => string) => (c: AbstractControl): ValidationErrors | null =>
  c.value && c.value < min() ? { tooEarly: true } : null;

// Lend a book to someone by name, or mark it returned. Looks like the confirm
// dialog, but has fields, so it's its own small component (ConfirmService is yes/no only).
// Opened by rendering it; tells the page it closed through "closed" (true = saved).
@Component({
  selector: 'app-loan-dialog',
  standalone: true,
  templateUrl: './loan-dialog.component.html',
  // The card is the confirm dialog's; the fields are the theme's nn-dialog__ classes
  styleUrls: ['../confirm-dialog/confirm-dialog.component.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [ReactiveFormsModule],
})
export class LoanDialogComponent implements OnInit {
  private myBooks = inject(MyBooksService);
  private dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  readonly book = input.required<MyBook>();
  readonly mode = input.required<LoanDialogMode>();
  readonly closed = output<boolean>();
  /** Extension mode: the due date the owner approved, just before "closed" (#149) */
  readonly approved = output<string>();

  readonly today = todayIso();
  readonly saving = signal(false);
  readonly submitted = signal(false);
  readonly error = signal<string | null>(null); // the API's message, e.g. a 400 or 409

  readonly borrowerName = new FormControl('', {
    nonNullable: true,
    validators: [Validators.required, Validators.maxLength(100), (c) => (c.value?.trim() ? null : { required: true })],
  });
  readonly lentOn = new FormControl(this.today, {
    nonNullable: true,
    validators: [Validators.required, notAfter(() => this.today)],
  });
  // Due on (#133): lent on + 1 month, following "Lent on" until the user changes it
  // (dirty); not before lent on. A passed date is fine (recording an old loan).
  readonly dueOn = new FormControl(addMonths(this.today, 1), {
    nonNullable: true,
    validators: [Validators.required, notBefore(() => this.lentOn.value)],
  });
  // "Not before the lend day" is added in ngOnInit: validators run as soon as a
  // control is created, and the book input isn't set yet at that point (NG0950)
  readonly returnedOn = new FormControl(this.today, {
    nonNullable: true,
    validators: [Validators.required, notAfter(() => this.today)],
  });
  // Bound with [formGroup] so (ngSubmit) fires and the browser's own submit
  // (which would reload the page) is stopped
  readonly form = new FormGroup({
    borrowerName: this.borrowerName,
    lentOn: this.lentOn,
    dueOn: this.dueOn,
    returnedOn: this.returnedOn,
  });

  constructor() {
    afterNextRender(() => this.dialog().nativeElement.showModal());
    // Both controls live and die with this component, so no unsubscribe is needed
    this.lentOn.valueChanges.subscribe((lentOn) => {
      if (!this.dueOn.dirty && lentOn) this.dueOn.setValue(addMonths(lentOn, 1));
      else this.dueOn.updateValueAndValidity(); // its minimum moved
    });
  }

  ngOnInit(): void {
    // The friend said when it came back (#85): start from their date, the owner may change it
    const reported = this.book().reportedReturnedDate;
    if (this.mode() === 'return' && reported) this.returnedOn.setValue(dateOnly(reported));
    this.returnedOn.addValidators(notBefore(() => this.lentOnDay()));
    this.returnedOn.updateValueAndValidity();
    // Changing the due date: start from the current one, not before the day it was lent.
    // Approving an extension (#149): the same, starting from the day the friend asked for.
    if (this.mode() === 'due-date' || this.mode() === 'extension') {
      const due = this.mode() === 'extension' ? this.book().requestedDueDate : this.book().dueDate;
      this.dueOn.setValidators([Validators.required, notBefore(() => this.lentOnDay())]);
      this.dueOn.setValue(due ? dateOnly(due) : addMonths(this.lentOnDay() || this.today, 1));
    }
  }

  /** The title and the save button */
  actionText(): string {
    switch (this.mode()) {
      case 'lend':
        return 'Lend';
      case 'due-date':
        return 'Change due date';
      case 'extension':
        return 'Approve extension';
      default:
        return this.isConfirm() ? 'Confirm return' : 'Mark as returned';
    }
  }

  icon(): string {
    switch (this.mode()) {
      case 'lend':
        return 'bi-box-arrow-up-right';
      case 'due-date':
        return 'bi-calendar-event';
      case 'extension':
        return 'bi-calendar-check';
      default:
        return 'bi-box-arrow-in-down-left';
    }
  }

  dueText(): string {
    return formatDay(this.book().dueDate);
  }

  requestedText(): string {
    return formatDay(this.book().requestedDueDate);
  }

  /** Return mode for a book the friend has reported returned: the owner confirms */
  isConfirm(): boolean {
    return this.mode() === 'return' && isReturnToConfirm(this.book());
  }

  reportedText(): string {
    return formatDay(this.book().reportedReturnedDate);
  }

  /** The day it was lent, the earliest it can have come back */
  lentOnDay(): string {
    const lentOn = this.book().lentOn;
    return lentOn ? dateOnly(lentOn) : '';
  }

  lentOnText(): string {
    return formatDay(this.book().lentOn);
  }

  save(): void {
    this.submitted.set(true);
    this.error.set(null);
    const b = this.book();
    let request: Observable<unknown>;
    if (this.mode() === 'lend') {
      if (this.borrowerName.invalid || this.lentOn.invalid || this.dueOn.invalid) return;
      request = this.myBooks.lend(b.bookId, this.borrowerName.value.trim(), this.lentOn.value, this.dueOn.value);
    } else if (this.mode() === 'due-date') {
      if (this.dueOn.invalid) return;
      request = this.myBooks.changeDueDate(b.bookId, this.dueOn.value);
    } else if (this.mode() === 'extension') {
      if (this.dueOn.invalid) return;
      request = this.myBooks.approveExtension(b.bookId, this.dueOn.value);
    } else {
      if (this.returnedOn.invalid) return;
      request = this.myBooks.markReturned(b.bookId, this.returnedOn.value);
    }

    this.saving.set(true);
    request.subscribe({
      next: () => {
        if (this.mode() === 'extension') this.approved.emit(this.dueOn.value);
        this.close(true);
      },
      error: (err) => {
        this.saving.set(false);
        this.error.set(
          err?.error?.errorMessages?.[0] ??
            (this.mode() === 'lend'
              ? "Couldn't lend the book. Try again."
              : this.mode() === 'due-date'
                ? "Couldn't change the due date. Try again."
                : this.mode() === 'extension'
                  ? "Couldn't approve the extension. Try again."
                : "Couldn't mark the book as returned. Try again."),
        );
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
