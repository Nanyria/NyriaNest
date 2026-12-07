import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { AdminBook, PagedResult } from '../../../../Models/interfaces';
import { BookService } from '../../../../Services/book.services';
import { PagerComponent } from '../../../layout/pager/pager.component';
import { BookStatusEnum, BookTypeEnums } from '../../../../Helpers/Enums/enum';
import { formatDay } from '../../../../Helpers/loan-dates';
import { FoldPanelComponent } from '../../../layout/fold-panel/fold-panel.component';
import { RouterLink } from '@angular/router';

type State = { kind: 'loading' } | { kind: 'error' } | { kind: 'ready'; data: PagedResult<AdminBook> };

const PAGE_SIZE = 10;

// The books the user owns (#63), from the admin catalogue filtered by owner: what's on
// the shelf, and what's lent out to whom. Changing them is done in Manage books.
@Component({
  selector: 'app-user-books-section',
  standalone: true,
  templateUrl: './user-books-section.component.html',
  styleUrls: ['./user-sections.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [FoldPanelComponent, PagerComponent, RouterLink],
  host: { class: 'ud-section' },
})
export class UserBooksSectionComponent {
  private bookService = inject(BookService);

  readonly userId = input.required<string>();
  readonly version = input(0);

  readonly state = signal<State>({ kind: 'loading' });
  private page = 1;

  readonly data = computed(() => {
    const s = this.state();
    return s.kind === 'ready' ? s.data : null;
  });

  readonly fallbackCover = 'assets/images/book-covers/BrownBook.svg';

  constructor() {
    effect(() => {
      this.userId();
      this.version();
      untracked(() => this.load());
    });
  }

  load(page = this.page) {
    this.page = page;
    this.state.set({ kind: 'loading' });
    this.bookService.getCatalogue({ ownerId: this.userId(), sort: 'titleAsc', page, pageSize: PAGE_SIZE }).subscribe({
      next: (res) => this.state.set({ kind: 'ready', data: res.result }),
      error: () => this.state.set({ kind: 'error' }),
    });
  }

  // The same states as Manage books, in short
  status(b: AdminBook): { label: string; css: string; detail: string } {
    if (b.adminStatus === BookStatusEnum.Removed) return { label: 'Removed', css: 'nn-tag--withdrawn', detail: b.adminStatusNotes ?? '' };
    if (b.bookStatus === BookStatusEnum.Lost) return { label: 'Lost', css: 'nn-tag--withdrawn', detail: b.adminStatusNotes ?? '' };
    if (b.bookType === BookTypeEnums.EBook)
      return b.hasEpub ? { label: 'Ready', css: 'nn-tag--available', detail: '' } : { label: 'No file', css: 'nn-tag--reserved', detail: '' };
    if (b.borrowerName) {
      const due = b.dueDate ? ` · ${b.isOverdue ? 'was due' : 'due'} ${formatDay(b.dueDate)}` : '';
      return { label: b.isOverdue ? 'Overdue' : 'Lent out', css: b.isOverdue ? 'nn-tag--overdue' : 'nn-tag--checked-out', detail: `to ${b.borrowerName}${due}` };
    }
    return { label: 'Available', css: 'nn-tag--available', detail: '' };
  }
}
