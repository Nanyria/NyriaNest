import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  afterNextRender,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MyBook } from '../../../Models/interfaces';
import { MyBooksService } from '../../../Services/my-books.service';

// For a lent book (#134): how it got lost. "lent" = somewhere during the loan, nobody to blame
export type LostHow = 'lent' | 'by-borrower' | 'returned-first';

// The owner marks their own book as lost (#134), with an optional note. Same card as
// the loan dialog; opened by rendering it, tells the page through "closed" (true = saved).
@Component({
  selector: 'app-lost-dialog',
  standalone: true,
  templateUrl: './lost-dialog.component.html',
  // The card is the confirm dialog's; the fields are the theme's nn-dialog__ classes
  styleUrls: ['../../layout/confirm-dialog/confirm-dialog.component.css'],
  styles: [
    `
      .lost__choices {
        display: grid;
        gap: 0.35rem;
        border: 0;
        margin: 0;
        padding: 0;
      }
      .lost__choices label {
        display: flex;
        align-items: center;
        gap: 0.5rem;
      }
      /* Like the filter panel's radios (theme.css) */
      .lost__choices input[type='radio'] {
        flex: 0 0 auto;
        width: 18px;
        height: 18px;
        margin: 0;
        accent-color: var(--nn-primary);
      }
    `,
  ],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [ReactiveFormsModule],
})
export class LostDialogComponent {
  private myBooks = inject(MyBooksService);
  private dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  readonly book = input.required<MyBook>();
  readonly closed = output<boolean>();

  readonly maxNoteLength = 500;
  readonly saving = signal(false);
  readonly error = signal<string | null>(null); // the API's message, e.g. a 400

  readonly how = new FormControl<LostHow>('lent', { nonNullable: true });
  readonly notes = new FormControl('', { nonNullable: true, validators: [Validators.maxLength(this.maxNoteLength)] });
  // Bound with [formGroup] so (ngSubmit) fires and the browser's own submit is stopped
  readonly form = new FormGroup({ how: this.how, notes: this.notes });

  constructor() {
    afterNextRender(() => this.dialog().nativeElement.showModal());
  }

  isLent(): boolean {
    return !!this.book().lentTo;
  }

  save(): void {
    if (this.notes.invalid) return;
    this.error.set(null);
    const lent = this.isLent();
    const notes = this.notes.value.trim();
    this.saving.set(true);
    this.myBooks
      .markLost(this.book().bookId, {
        lostByFriend: lent && this.how.value === 'by-borrower',
        returnedFirst: lent && this.how.value === 'returned-first',
        notes: notes || undefined,
      })
      .subscribe({
        next: () => this.close(true),
        error: (err) => {
          this.saving.set(false);
          this.error.set(err?.error?.errorMessages?.[0] ?? "Couldn't mark the book as lost. Try again.");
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
