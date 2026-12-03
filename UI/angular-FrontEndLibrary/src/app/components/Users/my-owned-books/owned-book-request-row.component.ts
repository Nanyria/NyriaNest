import { ChangeDetectionStrategy, Component, inject, input, output, signal } from '@angular/core';
import { Observable, firstValueFrom } from 'rxjs';
import { ApiResponse, BorrowRequest } from '../../../Models/interfaces';
import { BorrowRequestsService } from '../../../Services/borrow-requests.service';
import { ConfirmService } from '../../../Services/confirm.service';
import { ToastService } from '../../../Services/toast.service';
import { MyBooksCountsService } from '../../../Services/my-books-counts.service';
import { formatMoment } from '../../../Helpers/loan-dates';
import { LendRequestDialogComponent } from './lend-request-dialog.component';

/** "Bo", "Bo and Cy", "Bo, Cy and Di" */
export function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

// One friend asking to borrow one of my books (#85 10h): a row of Owned books'
// Requests view (Book · Asked by · Action), with Lend to X and Decline. Several friends may ask for the same book and the owner chooses: lending
// to one turns the others into reservations, and when the book is back they're all
// asked about again. Used as <tr app-owned-book-request-row>, so the table stays a table;
// the page puts the book's cell in the first friend's row, spanning everyone who asked.
@Component({
  selector: 'tr[app-owned-book-request-row]',
  standalone: true,
  templateUrl: './owned-book-request-row.component.html',
  styleUrls: ['./owned-book-request-row.component.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [LendRequestDialogComponent],
  host: { class: 'nn-table__row obr-row' },
})
export class OwnedBookRequestRowComponent {
  private borrowRequests = inject(BorrowRequestsService);
  private confirmDialog = inject(ConfirmService);
  private toast = inject(ToastService);
  private counts = inject(MyBooksCountsService);

  readonly bookTitle = input.required<string>();
  readonly request = input.required<BorrowRequest>();
  /** The others asking for the same book: the lend confirm says they keep waiting */
  readonly others = input<string[]>([]);

  /** A request was answered (or the answer failed): the page reloads */
  readonly answered = output<void>();

  readonly formatMoment = formatMoment;

  /** Being answered: the buttons are disabled meanwhile */
  readonly busy = signal(false);

  /** The lend dialog is open: the owner picks the due date (#133) */
  readonly choosingDueDate = signal(false);

  othersText(): string {
    const others = this.others();
    return others.length
      ? `${joinNames(others)} ${others.length === 1 ? 'keeps' : 'keep'} waiting; when it's back you choose again.`
      : '';
  }

  lend() {
    this.choosingDueDate.set(true);
  }

  async onLendDialogClosed(dueDate: string | null) {
    this.choosingDueDate.set(false);
    if (!dueDate) return;
    const title = this.bookTitle();
    const who = this.request().borrowerUserName;
    await this.answer(this.borrowRequests.accept(this.request().id, dueDate), {
      done: `"${title}" is lent to ${who}.`,
      icon: 'box-arrow-up-right',
      failure: `Couldn't lend "${title}" to ${who}.`,
    });
  }

  async decline() {
    const title = this.bookTitle();
    const who = this.request().borrowerUserName;
    const confirmed = await this.confirmDialog.confirm({
      title: `Decline ${who}'s request?`,
      message: `${who} is told you won't lend them "${title}" this time. They can ask again later.`,
      confirmLabel: 'Decline',
      danger: true,
      icon: 'x-circle',
    });
    if (!confirmed) return;
    await this.answer(this.borrowRequests.decline(this.request().id), {
      done: `You declined ${who}'s request for "${title}".`,
      icon: 'x-circle',
      failure: `Couldn't decline ${who}'s request for "${title}".`,
    });
  }

  // Sends the answer; a toast says how it went. The page reloads either way: if it
  // failed because something changed meanwhile (the friend withdrew), the list shows that.
  private async answer(call: Observable<ApiResponse<BorrowRequest>>, text: { done: string; icon: string; failure: string }) {
    this.busy.set(true);
    try {
      await firstValueFrom(call);
      this.toast.success(text.done, text.icon);
    } catch (err: any) {
      const reason: string | undefined = err?.error?.errorMessages?.[0];
      this.toast.error(reason ? `${text.failure} ${reason}` : text.failure);
    } finally {
      this.busy.set(false);
      this.counts.refresh();
      this.answered.emit();
    }
  }
}
