import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, ParamMap, Router, RouterLink } from '@angular/router';
import { readNumber } from '../../../Helpers/list-query';
import { BehaviorSubject, Observable, combineLatest, forkJoin, of } from 'rxjs';
import {
  catchError,
  map,
  startWith,
  switchMap,
} from 'rxjs/operators';
import { BookService } from '../../../Services/book.services';
import { ToastService } from '../../../Services/toast.service';
import { ConfirmService } from '../../../Services/confirm.service';
import { AuthService } from '../../../Services/auth.service';
import { PagerComponent } from '../../layout/pager/pager.component';
import { MenuDirective } from '../../layout/menu/menu.directive';
import { FilterBarComponent, FilterDef, FilterOption, OutsideChip } from '../../layout/filter-bar/filter-bar.component';
import { ReasonDialogComponent, ReasonDialogOptions } from '../../layout/reason-dialog/reason-dialog.component';
import {
  AdminBook,
  CatalogueQuery,
  CatalogueSort,
  CatalogueStatus,
  PagedResult,
} from '../../../Models/interfaces';
import {
  BookStatusEnum,
  BookTypeDisplayNames,
  BookTypeEnums,
  GenreDisplayNames,
  genreNames,
  GenreEnums,
  LanguageDisplayNames,
  bookTypeValues,
  genreValues,
} from '../../../Helpers/Enums/enum';
import { TipDirective } from '../../layout/tip/tip.directive';

type ViewState =
  | { kind: 'loading' }
  | { kind: 'error' }
  | { kind: 'ready'; data: PagedResult<AdminBook> };

const PAGE_SIZE = 10;

// The URL query string is the single source of truth for filters, sorting and
// paging, so refresh and the Back button keep the admin's place.
function readQuery(p: ParamMap): CatalogueQuery {
  return {
    q: p.get('q') ?? undefined,
    genre: readNumber(p, 'genre'),
    bookType: readNumber(p, 'bookType'),
    status: (p.get('status') as CatalogueStatus | null) ?? undefined,
    sort: (p.get('sort') as CatalogueSort | null) ?? 'titleAsc',
    page: readNumber(p, 'page') ?? 1,
    pageSize: PAGE_SIZE,
    ownerId: p.get('owner') ?? undefined, // from the user details page's Manage button (#168)
  };
}

@Component({
  selector: 'app-manage-books',
  standalone: true,
  templateUrl: './manage-books.component.html',
  styleUrls: ['./manage-books.component.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [TipDirective, RouterLink, PagerComponent, ReasonDialogComponent, MenuDirective, FilterBarComponent],
  host: { class: 'nn-compact' }, // the theme's tighter, lighter fields, like Add book
})
export class ManageBooksComponent {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private bookService = inject(BookService);
  private toast = inject(ToastService);
  private confirmDialog = inject(ConfirmService);
  private myId = inject(AuthService).getUserId();
  private refresh$ = new BehaviorSubject<void>(undefined);

  /** #136: every genre of a book, A→Z, e.g. "Children's, Fantasy" */
  genres(b: AdminBook): string {
    return genreNames(b.genres).join(', ');
  }
  readonly bookTypeNames = BookTypeDisplayNames;
  readonly languageNames = LanguageDisplayNames;
  readonly Status = BookStatusEnum;
  readonly fallbackCover = 'assets/images/book-covers/BrownBook.svg';

  readonly query = toSignal(this.route.queryParamMap.pipe(map(readQuery)), {
    initialValue: readQuery(this.route.snapshot.queryParamMap),
  });

  // Reloads whenever the URL changes or refresh$ fires (after an action)
  readonly state = toSignal(
    combineLatest([this.route.queryParamMap, this.refresh$]).pipe(
      switchMap(([params]) =>
        this.bookService.getCatalogue(readQuery(params)).pipe(
          map((res): ViewState =>
            res.isSuccess ? { kind: 'ready', data: res.result } : { kind: 'error' },
          ),
          catchError(() => of<ViewState>({ kind: 'error' })),
          startWith<ViewState>({ kind: 'loading' }),
        ),
      ),
    ),
    { initialValue: { kind: 'loading' } as ViewState },
  );

  // The current page, or null while loading or after an error
  readonly page = computed(() => {
    const s = this.state();
    return s.kind === 'ready' ? s.data : null;
  });

  // The counters, and the 12 in the filter bar's "3 of 12 books". The API only counts
  // what a query matches, so ask for a one-book page per counter, with no other filter;
  // again after an action (refresh$), not when the filters change. null: not known.
  readonly counts = toSignal(
    this.refresh$.pipe(
      switchMap(() => {
        const count = (bookType?: BookTypeEnums) =>
          this.bookService.getCatalogue({ sort: 'titleAsc', page: 1, pageSize: 1, bookType }).pipe(
            map((res) => (res.isSuccess ? res.result.totalCount : null)),
            catchError(() => of(null)),
          );
        return forkJoin({ all: count(), ebooks: count(BookTypeEnums.EBook) });
      }),
    ),
    { initialValue: { all: null, ebooks: null } },
  );

  readonly EBook = BookTypeEnums.EBook;

  // All books / E-books: the Filter card's Format, so its chip shows too; pressing
  // the counter that's on again shows all. (Physical books is a placeholder until the
  // API can filter on several formats.)
  showFormat(bookType: BookTypeEnums | null) {
    const on = bookType !== null && this.query().bookType === bookType;
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { bookType: on ? null : bookType, page: null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  readonly hasFilters = computed(() => {
    const q = this.query();
    return !!(q.q || q.genre !== undefined || q.bookType !== undefined || q.status || q.ownerId);
  });

  // ?owner= isn't in the Filter card, so it shows as a chip of its own (× takes it off).
  // Every book on the page is that owner's, so the name comes from the first one.
  readonly outsideChips = computed((): OutsideChip[] => {
    if (!this.query().ownerId) return [];
    return [{ key: 'owner', filter: 'Owner', label: this.page()?.items[0]?.ownerName ?? 'One user' }];
  });

  // Shown above the list when an action (mark lost, delete, …) fails
  readonly actionError = signal<string | null>(null);

  // Sort in the filter bar (which also has the search). The values are the backend's
  // CatalogueSort names (anything else gets a 400); titleAsc is the default, left out of the URL.
  readonly sortOptions: FilterOption[] = [
    { value: 'titleAsc', label: 'Title A → Z' },
    { value: 'titleDesc', label: 'Title Z → A' },
    { value: 'authorAsc', label: 'Author A → Z' },
    { value: 'yearDesc', label: 'Newest first' },
    { value: 'yearAsc', label: 'Oldest first' },
  ];

  // The Filter card. Every value is listed (the API filters, so the page can't know
  // which ones the books have); "All" is the card's "Any genre", not a genre.
  // Status values are BookStatusEnum names, which the API matches in any case.
  readonly filterDefs: FilterDef[] = [
    {
      key: 'genre',
      label: 'Genre',
      allLabel: 'Any genre',
      options: genreValues
        .filter((g) => g !== GenreEnums.All)
        .map((g) => ({ value: String(g), label: GenreDisplayNames[g] })),
    },
    {
      key: 'bookType',
      label: 'Format',
      allLabel: 'Any format',
      options: bookTypeValues.map((t) => ({ value: String(t), label: BookTypeDisplayNames[t] })),
    },
    {
      key: 'status',
      label: 'Status',
      allLabel: 'Any status',
      kind: 'choices',
      options: [
        { value: 'available', label: 'Available' },
        { value: 'checkedOut', label: 'Lent out' },
        { value: 'overdue', label: 'Overdue' },
        { value: 'ready', label: 'Ready (e-book)' },
        { value: 'noFile', label: 'No file (e-book)' },
        { value: 'lost', label: 'Lost' },
        { value: 'removed', label: 'Removed' },
      ],
    },
  ];

  goToPage(page: number) {
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { page: page === 1 ? null : page },
      queryParamsHandling: 'merge',
    });
  }

  // The filter bar keeps its search box in step with ?q=
  clearAll() {
    this.router.navigate([], { relativeTo: this.route, queryParams: {} });
  }

  retry() {
    this.refresh$.next();
  }
  // The status shown in the pill, matching the Status filter. A taken-down book
  // is Lost/Removed whatever else is true; an e-book is Ready or NoFile (it isn't
  // lent); a physical book is Available, Lent out or Overdue. Reservations aren't
  // shown: owned books can't be reserved any more.
  displayStatus(b: AdminBook): BookStatusEnum {
    // Removed first: a book can be Lost too (#134), and Removed is the admin's
    if (this.isWithdrawn(b)) return b.adminStatus === BookStatusEnum.Removed ? BookStatusEnum.Removed : b.bookStatus;
    if (this.isEbook(b)) return b.hasEpub ? BookStatusEnum.Ready : BookStatusEnum.NoFile;
    if (b.borrowerName) return b.isOverdue ? BookStatusEnum.Overdue : BookStatusEnum.CheckedOut;
    return BookStatusEnum.Available;
  }

  statusLabel(b: AdminBook): string {
    switch (this.displayStatus(b)) {
      case BookStatusEnum.CheckedOut: return 'Lent out';
      case BookStatusEnum.Overdue: return 'Overdue';
      case BookStatusEnum.Ready: return 'Ready';
      case BookStatusEnum.NoFile: return 'No file';
      case BookStatusEnum.Lost: return 'Lost';
      case BookStatusEnum.Removed: return 'Removed';
      default: return 'Available';
    }
  }

  statusClass(b: AdminBook): string {
    switch (this.displayStatus(b)) {
      case BookStatusEnum.CheckedOut: return 'nn-tag--checked-out';
      case BookStatusEnum.Overdue: return 'nn-tag--overdue';
      case BookStatusEnum.NoFile: return 'nn-tag--reserved'; // amber: needs an admin
      case BookStatusEnum.Lost:
      case BookStatusEnum.Removed: return 'nn-tag--withdrawn';
      default: return 'nn-tag--available'; // Available and Ready
    }
  }

  // The small line under the pill: the admin's note, who has it, or the file
  statusDetail(b: AdminBook): string {
    if (this.isWithdrawn(b)) {
      const lent = b.borrowerName ? `Still lent to ${b.borrowerName}` : '';
      return [b.adminStatusNotes, lent].filter(Boolean).join(' · ');
    }
    if (this.isEbook(b)) return b.hasEpub ? 'EPUB attached' : 'Upload an EPUB';
    if (!b.borrowerName) return '';
    if (b.isOverdue && b.dueDate) {
      const days = Math.ceil((Date.now() - new Date(b.dueDate).getTime()) / 86_400_000);
      return `${b.borrowerName} · ${days} day${days === 1 ? '' : 's'} overdue`;
    }
    const due = b.dueDate
      ? new Date(b.dueDate).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
      : '';
    return due ? `${b.borrowerName} · due ${due}` : b.borrowerName;
  }

  isEbook(b: AdminBook) {
    return b.bookType === BookTypeEnums.EBook;
  }

  isWithdrawn(b: AdminBook) {
    return !!b.adminStatus || b.bookStatus === BookStatusEnum.Lost || b.bookStatus === BookStatusEnum.Removed;
  }

  // The pill under the author: whose book it is, or the shared library.
  // Not a link until the admin user page (#135) gives it somewhere to go.
  ownerTag(b: AdminBook): { text: string; icon: string; shared: boolean } {
    if (!b.ownerId) return { text: 'Shared', icon: 'collection', shared: true };
    return { text: b.ownerName ?? 'Unknown owner', icon: 'person', shared: false };
  }

  markLost(b: AdminBook) {
    this.confirmAdminStatus(b, BookStatusEnum.Lost);
  }

  markRemoved(b: AdminBook) {
    this.confirmAdminStatus(b, BookStatusEnum.Removed);
  }

  // Shared-library books and an admin's own books need no reason; someone else's do
  // (the API refuses without one, and the owner is told it)
  private isSomeoneElses(b: AdminBook): boolean {
    return !!b.ownerId && b.ownerId !== this.myId;
  }

  // Open while an admin gives a reason; the dialog runs the action itself
  readonly reasonDialog = signal<{ options: ReasonDialogOptions; success: { message: string; icon: string } } | null>(null);

  onReasonDialogClosed(done: boolean) {
    const open = this.reasonDialog();
    this.reasonDialog.set(null);
    if (!done || !open) return;
    this.toast.success(open.success.message, open.success.icon);
    this.refresh$.next();
  }

  // Restore on a shared or own book needs no question: marking it again undoes it
  restore(b: AdminBook) {
    const success = { message: `"${b.title}" was restored.`, icon: 'arrow-counterclockwise' };
    const fallbackError = `Couldn't restore "${b.title}".`;
    if (this.isSomeoneElses(b)) {
      this.askReason({
        kind: 'restore',
        title: `Restore "${b.title}"?`,
        message: `${b.ownerName ?? 'The owner'} is told why.`,
        confirmLabel: 'Restore',
        icon: success.icon,
        action: (reason) => this.bookService.clearAdminStatus(b.bookId, reason),
        fallbackError,
      }, success);
      return;
    }
    this.run(this.bookService.clearAdminStatus(b.bookId), success, fallbackError);
  }

  // A book lent to a name can be deleted anyway (the loan goes too), so the
  // dialog says so and the request confirms it. A member's loan still gets a 409,
  // shown as the API's message.
  async delete(b: AdminBook) {
    const lent = b.borrowerName ? `It's marked as lent to ${b.borrowerName}; the loan is removed too. ` : '';
    const message = b.hasEpub ? `${lent}This can't be undone. Its EPUB file will be deleted too.` : `${lent}This can't be undone.`;
    const title = `Delete "${b.title}"?`;
    const success = { message: `"${b.title}" was deleted.`, icon: 'trash3' };
    const fallbackError = `Couldn't delete "${b.title}".`;
    const confirmLent = !!b.borrowerName;

    if (this.isSomeoneElses(b)) {
      this.askReason({
        kind: 'delete',
        title,
        message: `${message} ${b.ownerName ?? 'The owner'} is told why.`,
        confirmLabel: 'Delete',
        icon: success.icon,
        danger: true,
        action: (reason) => this.bookService.deleteBook(String(b.bookId), { reason, confirmLent }),
        fallbackError,
      }, success);
      return;
    }

    const confirmed = await this.confirmDialog.confirm({
      title, message, confirmLabel: 'Delete', danger: true, icon: success.icon,
    });
    if (!confirmed) return;
    this.run(this.bookService.deleteBook(String(b.bookId), { confirmLent }), success, fallbackError);
  }

  // Not shown as dangerous: Restore undoes it
  private async confirmAdminStatus(b: AdminBook, status: BookStatusEnum.Lost | BookStatusEnum.Removed) {
    const label = status === BookStatusEnum.Lost ? 'lost' : 'removed';
    const icon = status === BookStatusEnum.Lost ? 'question-circle' : 'archive';
    const title = `Mark "${b.title}" as ${label}?`;
    // Lost ends the loan (#134); Removed keeps it, to come back with a restore
    const loan = !b.borrowerName
      ? ''
      : status === BookStatusEnum.Lost
        ? ` The loan to ${b.borrowerName} ends.`
        : ` It stays marked as lent to ${b.borrowerName}.`;
    const message = `Readers won't see it until you restore it.${loan}`;
    const success = { message: `"${b.title}" was marked as ${label}.`, icon };
    const fallbackError = `Couldn't mark "${b.title}" as ${label}.`;

    if (this.isSomeoneElses(b)) {
      this.askReason({
        kind: status === BookStatusEnum.Lost ? 'lost' : 'removed',
        title,
        message: `${message} ${b.ownerName ?? 'The owner'} is told why.`,
        confirmLabel: `Mark as ${label}`,
        icon,
        action: (reason) => this.bookService.setAdminStatus(b.bookId, status, reason),
        fallbackError,
      }, success);
      return;
    }

    const confirmed = await this.confirmDialog.confirm({ title, message, confirmLabel: `Mark as ${label}`, icon });
    if (!confirmed) return;
    this.run(this.bookService.setAdminStatus(b.bookId, status), success, fallbackError);
  }

  private askReason(options: ReasonDialogOptions, success: { message: string; icon: string }) {
    this.actionError.set(null);
    this.reasonDialog.set({ options, success });
  }

  // Runs an action, reloads the list and shows a toast. On failure, shows the
  // API's own message if there is one (e.g. "Return this book before deleting it.").
  // The toast icon matches the menu item's icon.
  private run(
    action: Observable<unknown>,
    success: { message: string; icon: string },
    fallbackMessage: string,
  ) {
    this.actionError.set(null);
    action.subscribe({
      next: () => {
        this.toast.success(success.message, success.icon);
        this.refresh$.next();
      },
      error: (err) => this.actionError.set(err?.error?.errorMessages?.[0] ?? fallbackMessage),
    });
  }
}
