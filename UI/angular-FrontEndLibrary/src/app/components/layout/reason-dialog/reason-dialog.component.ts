import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  input,
  output,
  signal,
} from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { Observable } from 'rxjs';
import { ModalDialog } from '../modal-dialog/modal-dialog';

export type ReasonKind =
  | 'edit' | 'delete' | 'removed' | 'lost' | 'restore'
  | 'return' | 'due-date' | 'extension-approve' | 'extension-decline'
  | 'cancel-request' | 'remove-review' | 'report-review';

export const OTHER_REASON = 'Other';

// The reasons an admin picks from when acting on someone else's book (#83).
// The API takes any text, so these can change freely. "Other" asks for their own words.
export const REASON_PRESETS: Record<ReasonKind, string[]> = {
  edit: ['Wrong or missing details', 'Inappropriate content'],
  delete: ['Duplicate', 'Not a real book / spam', 'Inappropriate content'],
  removed: ['Inappropriate content', 'Not a real book / spam', 'Duplicate'],
  lost: ['Reported lost by the owner'],
  restore: ['Removed by mistake', 'The problem is fixed'],
  // A user's loans, requests and reviews, from the user details page (#63)
  'cancel-request': ['The request is no longer needed', 'Asked by the user'],
  'remove-review': ['Inappropriate content', 'Spam', 'Spoilers'],
  // A reader reports a review (#190): the API takes these as ReviewReportReason, see REPORT_REASONS
  'report-review': ['Spam', 'Rude or hurtful', 'Off topic', 'Spoilers'],
  return: ['The owner asked for help', 'The book is back but was never marked'],
  'due-date': ['Agreed with the owner and the borrower', 'Wrong date set'],
  'extension-approve': ['The owner asked for help', 'The owner is away'],
  'extension-decline': ['The owner asked for help', 'The owner is away'],
};

// Same limit as the API (BookEditRequest.Reason and the others)
export const REASON_MAX_LENGTH = 200;

/** An optional date beside the reason, e.g. a new due date (#63). Sent as "yyyy-MM-dd". */
export interface ReasonDialogDate {
  label: string;
  initial?: string;
  min?: string;
  required?: boolean;
  hint?: string;
}

/** Words beside any reason, not only Other (#190: reporting a review). Optional, except for Other. */
export interface ReasonDialogDetails {
  label: string;
  maxLength: number;
}

export interface ReasonDialogOptions {
  kind: ReasonKind;
  title: string;
  message?: string;
  reasonLabel?: string; // default: "Reason (the owner sees it)"
  date?: ReasonDialogDate;
  // Given: a text field under every reason, and the action gets the reason picked ("Other" too)
  // and the words apart. Not given: Other's words are the reason.
  details?: ReasonDialogDetails;
  confirmLabel: string;
  icon: string; // Bootstrap icon name without "bi-"
  danger?: boolean;
  // Runs with the chosen reason. The dialog stays open on failure and shows the API's message.
  action: (reason: string, date?: string, details?: string) => Observable<unknown>;
  fallbackError: string;
}

// The confirm dialog with a reason: a list of presets, and a text field for "Other".
// The reason goes to the owner in their notification, so the admin has to give one.
// Opened by rendering it; tells the page it closed through "closed" (true = done).
@Component({
  selector: 'app-reason-dialog',
  standalone: true,
  templateUrl: './reason-dialog.component.html',
  styleUrls: ['../confirm-dialog/confirm-dialog.component.css', './reason-dialog.component.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [ReactiveFormsModule],
})
export class ReasonDialogComponent extends ModalDialog<boolean> implements OnInit {
  protected override readonly dismissed = false;
  protected override busy(): boolean {
    return this.saving();
  }


  readonly options = input.required<ReasonDialogOptions>();
  readonly closed = output<boolean>();

  readonly other = OTHER_REASON;
  maxLength = REASON_MAX_LENGTH;
  readonly saving = signal(false);
  readonly submitted = signal(false);
  readonly error = signal<string | null>(null);

  readonly preset = new FormControl('', { nonNullable: true, validators: [Validators.required] });
  readonly otherText = new FormControl('', {
    nonNullable: true,
    validators: [Validators.maxLength(REASON_MAX_LENGTH)],
  });
  // Bound with [formGroup] so (ngSubmit) fires and the browser's own submit
  // (which would reload the page) is stopped
  readonly date = new FormControl('', { nonNullable: true });
  readonly form = new FormGroup({ preset: this.preset, otherText: this.otherText, date: this.date });

  ngOnInit(): void {
    this.date.setValue(this.options().date?.initial ?? '');
    const details = this.options().details;
    if (details) {
      this.maxLength = details.maxLength;
      this.otherText.setValidators(Validators.maxLength(details.maxLength));
    }
  }

  /** The text field: always with details, otherwise only for Other */
  showsText(): boolean {
    return !!this.options().details || this.isOther();
  }

  dateMissing(): boolean {
    return !!this.options().date?.required && !this.date.value;
  }

  presets(): string[] {
    return REASON_PRESETS[this.options().kind];
  }

  isOther(): boolean {
    return this.preset.value === OTHER_REASON;
  }

  // "Other" needs words of its own; whitespace doesn't count
  otherMissing(): boolean {
    return this.isOther() && !this.otherText.value.trim();
  }

  save(): void {
    this.submitted.set(true);
    this.error.set(null);
    if (this.preset.invalid || this.otherMissing() || this.otherText.invalid || this.dateMissing()) return;

    const words = this.otherText.value.trim();
    const withDetails = !!this.options().details;
    const reason = withDetails || !this.isOther() ? this.preset.value : words;
    this.saving.set(true);
    this.options().action(reason, this.date.value || undefined, withDetails ? words || undefined : undefined).subscribe({
      next: () => this.close(true),
      error: (err) => {
        this.saving.set(false);
        this.error.set(err?.error?.errorMessages?.[0] ?? this.options().fallbackError);
      },
    });
  }
}
