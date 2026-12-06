import { Component, OnInit, OnDestroy, ChangeDetectionStrategy, ElementRef, HostListener, inject } from '@angular/core';
import { ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { Observable, catchError, forkJoin, map, of } from 'rxjs';

import { BookService } from '../../../Services/book.services';
import { HasUnsavedChanges } from '../../../Services/unsaved-changes.guard';
import { ToastService } from '../../../Services/toast.service';
import { ConfirmService } from '../../../Services/confirm.service';
import { MyBooksService } from '../../../Services/my-books.service';
import { AuthService } from '../../../Services/auth.service';
import { OTHER_REASON, REASON_MAX_LENGTH, REASON_PRESETS } from '../../layout/reason-dialog/reason-dialog.component';
import { EditBookDto, SlimBookDto } from '../../../Models/interfaces';
import { CoverError, prepareCoverImage } from '../../../Helpers/cover-image';
import {
  BookArea,
  BookControlName,
  BookForm,
  BookFormat,
  FIELDS,
  FieldRef,
  PreparedCover,
  bookFormValues,
  bookFormats,
  buildBookForm,
  epubFileError,
  epubFileValidator,
  firstType,
  serverMessages,
  toSlimBook,
} from '../../../Helpers/book-form';
import {
  GenreDisplayNames,
  LanguageEnums,
  LanguageDisplayNames,
  BookTypeEnums,
  BookTypeDisplayNames,
  languageValues,
  realGenres,
} from '../../../Helpers/Enums/enum';

type LoadState = 'loading' | 'error' | 'ready';

// A file request made after the details are saved
type FileUpload = { what: 'epub' | 'cover'; request: Observable<unknown> };

// One page for adding and editing, for own books and admins alike; the route decides:
// /my/owned-books/add, /my/owned-books/:id/edit, /admin/manage-books/add, /admin/manage-books/:id/edit
@Component({
  selector: 'app-addbook',
  standalone: true,
  templateUrl: './addBook.component.html',
  styleUrls: ['./addBook.component.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [ReactiveFormsModule, RouterModule],
})
export class AddBookComponent implements OnInit, OnDestroy, HasUnsavedChanges {
  addBookForm!: BookForm;

  // Set when editing, null when adding
  bookId: string | null = null;
  area: BookArea = 'admin';
  loadState: LoadState = 'ready';

  // The formats this book may have. Adding: by area ('my' = own book, 'admin' =
  // shared library). Editing: by whose book it is, set once it's loaded.
  private formats: BookFormat[] = bookFormats('admin');

  readonly BookTypeEnums = BookTypeEnums;
  readonly GenreDisplayNames = GenreDisplayNames;
  readonly LanguageDisplayNames = LanguageDisplayNames;
  readonly genreOptions = realGenres;
  readonly languageOptions = languageValues.filter((l) => l !== LanguageEnums.Undefined);

  isSaving = false;
  submitAttempted = false;
  serverErrors: string[] = [];
  bannerTitle = '';
  private saved = false; // lets the page close without the unsaved-changes question

  // Edit mode: what the book has on the server right now
  hasStoredEpub = false;
  storedEpubName: string | null = null;
  storedEpubSize: number | null = null;
  private storedBookType: BookTypeEnums | null = null;

  // EPUB drop area
  isDraggingEpub = false;
  rejectedEpubName = '';
  epubError = '';

  coverPreviewFailed = false;

  // Cover: a pasted URL or a picked picture, never both (#37). The picked
  // picture is already shrunk; it's uploaded after the details are saved.
  coverFilePreview: string | null = null; // object URL of the picked picture
  isDraggingCover = false;
  isPreparingCover = false;
  coverError = '';
  // Edit mode: the cover the book has now; sent with the details while a
  // picked picture waits to replace it
  private storedCoverUrl = '';

  // An admin editing someone else's book gives a reason; the owner is told it (#83)
  needsReason = false;
  ownerName: string | null = null;
  readonly reasonPresets = REASON_PRESETS.edit;
  readonly otherReason = OTHER_REASON;
  readonly reasonMaxLength = REASON_MAX_LENGTH;
  private myId = inject(AuthService).getUserId();

  constructor(
    private bookService: BookService,
    private myBooks: MyBooksService,
    private router: Router,
    private route: ActivatedRoute,
    private toast: ToastService,
    private confirmDialog: ConfirmService,
    private host: ElementRef<HTMLElement>,
  ) {}

  ngOnInit(): void {
    this.bookId = this.route.snapshot.paramMap.get('id');
    this.area = this.route.snapshot.data['area'] === 'my' ? 'my' : 'admin';

    // Adding with only one possible format: pick it and its first type up front
    this.formats = bookFormats(this.area);
    const onlyFormat = !this.isEdit && this.formats.length === 1 ? this.formats[0] : null;
    this.addBookForm = buildBookForm(onlyFormat);

    this.addBookForm.controls.bookType.valueChanges.subscribe((type) => this.applyEpubRule(type));
    // A type picked up front (one format) needs the rule too
    if (onlyFormat) this.applyEpubRule(this.bookType);

    // Typing a URL drops a picked picture (picking one empties the URL)
    this.addBookForm.controls.coverImagePath.valueChanges.subscribe((url) => {
      this.coverPreviewFailed = false;
      if ((url ?? '').trim() && this.coverFile) this.removeCoverFile();
    });

    if (this.bookId) {
      this.loadBook(this.bookId);
    }
  }

  // The EPUB is required for new e-books only; any other type drops the file.
  // When editing, the details can be saved without one (the catalogue flags it).
  private applyEpubRule(type: BookTypeEnums | null): void {
    const epub = this.addBookForm.controls.epubFile;
    if (type === BookTypeEnums.EBook) {
      epub.setValidators(this.isEdit ? [epubFileValidator] : [Validators.required, epubFileValidator]);
    } else {
      epub.clearValidators();
      epub.setValue(null);
      this.clearEpubError();
    }
    epub.updateValueAndValidity();
  }

  get isEdit(): boolean {
    return this.bookId !== null;
  }

  // ---------- Where the page belongs ----------

  /** The list this page came from and returns to */
  get backLink(): string {
    return this.area === 'my' ? '/my/owned-books' : '/admin/manage-books';
  }

  get backLabel(): string {
    return this.area === 'my' ? 'Back to My owned books' : 'Back to Manage books';
  }

  get heading(): string {
    if (this.isEdit) return 'Edit book';
    return this.area === 'my' ? 'Add a book to your shelf' : 'Add a shared e-book';
  }

  get formatHelp(): string {
    if (this.isEdit) return 'Select what type of book this is.';
    return this.area === 'my'
      ? 'It goes on My owned books, where you can keep track of who has borrowed it.'
      : 'It goes in the shared library, where every reader can read it.';
  }

  /** Physical/Digital is a choice only when both are possible */
  get showFormatChoice(): boolean {
    return this.formats.length > 1;
  }

  private loadBook(id: string): void {
    this.loadState = 'loading';
    const request: Observable<{ isSuccess: boolean; result: Omit<EditBookDto, 'bookId'> }> =
      this.area === 'my' ? this.myBooks.get(Number(id)) : this.bookService.getBookById(id);
    request.subscribe({
      next: (res) => (res.isSuccess ? this.fillForm(res.result) : (this.loadState = 'error')),
      error: () => (this.loadState = 'error'),
    });
  }

  // reset() instead of patchValue() so the loaded values count as unchanged
  private fillForm(book: Omit<EditBookDto, 'bookId'>): void {
    this.formats = bookFormats(this.area, book.ownerId);
    this.addBookForm.reset(bookFormValues(book, this.formats));

    // Same rule as the API: an admin on someone else's book (not a shared one, not their own)
    this.needsReason = this.area === 'admin' && !!book.ownerId && book.ownerId !== this.myId;
    this.ownerName = book.ownerName ?? null;
    if (this.needsReason) {
      const preset = this.addBookForm.controls.reasonPreset;
      preset.setValidators(Validators.required);
      preset.updateValueAndValidity();
    }

    this.hasStoredEpub = book.hasEpub;
    this.storedEpubName = book.epubFileName ?? null;
    this.storedEpubSize = book.epubFileSize ?? null;
    this.storedBookType = book.bookType;
    this.storedCoverUrl = book.coverImagePath ?? '';
    this.loadState = 'ready';
  }

  hasUnsavedChanges(): boolean {
    return !this.saved && this.addBookForm.dirty;
  }

  // Closing or reloading the tab; the browser shows its own "Leave site?" question
  @HostListener('window:beforeunload', ['$event'])
  warnBeforeUnload(event: BeforeUnloadEvent): void {
    if (this.hasUnsavedChanges()) {
      event.preventDefault();
    }
  }

  get format(): BookFormat | null {
    return this.addBookForm.controls.format.value;
  }

  get bookType(): BookTypeEnums | null {
    return this.addBookForm.controls.bookType.value;
  }

  get isEbook(): boolean {
    return this.bookType === BookTypeEnums.EBook;
  }

  get epubFile(): File | null {
    return this.addBookForm.controls.epubFile.value;
  }

  get removeStoredEpub(): boolean {
    return this.addBookForm.controls.removeStoredEpub.value;
  }

  // Edit mode: an e-book with a file is being changed to another type,
  // so saving will delete the file
  get epubWillBeDeleted(): boolean {
    return this.hasStoredEpub && this.bookType !== null && !this.isEbook;
  }

  // Something about the book itself changed (details or EPUB). The reason only
  // explains a change, so picking one alone leaves nothing to save: otherwise the
  // owner would be told about an edit that changed nothing.
  get detailsChanged(): boolean {
    return Object.entries(this.addBookForm.controls).some(
      ([name, control]) => name !== 'reasonPreset' && name !== 'reasonOther' && control.dirty,
    );
  }

  get isOtherReason(): boolean {
    return this.addBookForm.controls.reasonPreset.value === OTHER_REASON;
  }

  // What's sent as the reason: the preset, or the admin's own words for "Other"
  get reason(): string {
    const { reasonOther, reasonPreset } = this.addBookForm.controls;
    return this.isOtherReason ? reasonOther.value.trim() : reasonPreset.value;
  }

  get coverUrl(): string {
    return this.addBookForm.controls.coverImagePath.value.trim();
  }

  get coverFile(): PreparedCover | null {
    return this.addBookForm.controls.coverFile.value;
  }

  // What the preview shows: the picked picture, otherwise the pasted URL
  get coverPreview(): string {
    return this.coverFilePreview ?? this.coverUrl;
  }

  // The fields that block saving, in page order. Each field's own message
  // explains what's wrong; this drives the summary and the jump to the first one.
  get invalidFields(): FieldRef[] {
    return FIELDS.filter((f) => f.controls.some((name) => this.addBookForm.controls[name].invalid));
  }

  // Format and type are picked with buttons, which never mark the controls as
  // touched, so their message only appears after a save attempt
  get showFormatError(): boolean {
    return this.showError('format') || this.showError('bookType');
  }

  // A save was tried and something still blocks it
  get hasBlockingErrors(): boolean {
    return this.submitAttempted && this.invalidFields.length > 0;
  }

  // Next to the save button. The button stays clickable (except when nothing
  // changed in edit mode), so this only sums up what a save attempt found.
  get saveHint(): string {
    if (this.isEdit && !this.detailsChanged) return 'No changes to save yet.';
    if (!this.hasBlockingErrors) return '';
    const count = this.invalidFields.length;
    return count === 1 ? '1 field needs attention.' : `${count} fields need attention.`;
  }

  // Picking a format preselects its first type.
  // patchValue() doesn't mark anything as changed, so these do it themselves.
  // They mark the control (which marks the form too), so detailsChanged sees it.
  setFormat(format: BookFormat): void {
    if (this.format === format) return;
    this.addBookForm.patchValue({
      format,
      bookType: firstType(format),
    });
    this.addBookForm.controls.bookType.markAsDirty();
  }

  setBookType(type: BookTypeEnums): void {
    if (this.bookType === type) return;
    this.addBookForm.patchValue({ bookType: type });
    this.addBookForm.controls.bookType.markAsDirty();
  }

  showError(name: BookControlName): boolean {
    const control = this.addBookForm.controls[name];
    return control.invalid && (control.dirty || control.touched);
  }

  // ---------- EPUB file ----------

  onEpubSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.takeEpub(input.files?.[0] ?? null);
    input.value = ''; // lets the same file be picked again after Remove
  }

  onEpubDragOver(event: DragEvent): void {
    event.preventDefault(); // required, otherwise the browser never fires drop
    this.isDraggingEpub = true;
  }

  onEpubDragLeave(): void {
    this.isDraggingEpub = false;
  }

  onEpubDrop(event: DragEvent): void {
    event.preventDefault();
    this.isDraggingEpub = false;
    this.takeEpub(event.dataTransfer?.files?.[0] ?? null);
  }

  // A file dropped next to a drop area would make the browser open it and
  // throw the form away; outside the drop areas a drop does nothing instead
  @HostListener('window:dragover', ['$event'])
  @HostListener('window:drop', ['$event'])
  preventFileOpen(event: DragEvent): void {
    event.preventDefault();
    const target = event.target as HTMLElement | null;
    if (event.dataTransfer && !target?.closest('.add-book__drop, .add-book__file')) {
      event.dataTransfer.dropEffect = 'none';
    }
  }

  removeEpub(): void {
    this.addBookForm.controls.epubFile.setValue(null);
    this.clearEpubError();
  }

  // Edit mode: nothing is deleted until the admin saves
  setRemoveStoredEpub(remove: boolean): void {
    this.addBookForm.patchValue({ removeStoredEpub: remove });
    this.addBookForm.controls.removeStoredEpub.markAsDirty();
  }

  private takeEpub(file: File | null): void {
    if (!file) return;
    const error = epubFileError(file);
    if (error) {
      this.epubError = error;
      this.rejectedEpubName = file.name;
      this.addBookForm.controls.epubFile.setValue(null);
      return;
    }
    this.clearEpubError();
    this.addBookForm.controls.epubFile.setValue(file);
    this.addBookForm.controls.epubFile.markAsDirty();
  }

  private clearEpubError(): void {
    this.epubError = '';
    this.rejectedEpubName = '';
  }

  // ---------- Cover image ----------

  onCoverSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.takeCover(input.files?.[0] ?? null);
    input.value = ''; // lets the same picture be picked again after Remove
  }

  onCoverDragOver(event: DragEvent): void {
    event.preventDefault(); // required, otherwise the browser never fires drop
    this.isDraggingCover = true;
  }

  onCoverDragLeave(): void {
    this.isDraggingCover = false;
  }

  onCoverDrop(event: DragEvent): void {
    event.preventDefault();
    this.isDraggingCover = false;
    this.takeCover(event.dataTransfer?.files?.[0] ?? null);
  }

  removeCoverFile(): void {
    this.addBookForm.controls.coverFile.setValue(null);
    this.setCoverFilePreview(null);
    this.coverError = '';
  }

  // Shrinks the picture first (cover-image.ts); a picture that can't be used
  // leaves the cover as it was and says why
  private async takeCover(file: File | null): Promise<void> {
    if (!file) return;
    this.coverError = '';
    this.isPreparingCover = true;
    try {
      const prepared = await prepareCoverImage(file);
      const control = this.addBookForm.controls.coverFile;
      control.setValue({ ...prepared, name: file.name });
      control.markAsDirty();
      this.setCoverFilePreview(URL.createObjectURL(prepared.blob));
      this.coverPreviewFailed = false;
      // A picture replaces a pasted URL
      if (this.coverUrl) {
        this.addBookForm.controls.coverImagePath.setValue('', { emitEvent: false });
        this.addBookForm.controls.coverImagePath.markAsDirty();
      }
    } catch (error) {
      this.coverError =
        error instanceof CoverError ? error.message : "Picture couldn't be read. Formats allowed: JPEG, PNG or WebP.";
    } finally {
      this.isPreparingCover = false;
    }
  }

  private setCoverFilePreview(url: string | null): void {
    if (this.coverFilePreview) URL.revokeObjectURL(this.coverFilePreview);
    this.coverFilePreview = url;
  }

  ngOnDestroy(): void {
    this.setCoverFilePreview(null);
  }

  formatSize(bytes: number): string {
    if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }

  // ---------- Save ----------

  async onSubmit(): Promise<void> {
    // A picture still being shrunk would otherwise be left out of the save
    if (this.isSaving || this.isPreparingCover) return;
    if (this.addBookForm.invalid) {
      this.submitAttempted = true;
      this.addBookForm.markAllAsTouched();
      this.focusFirstInvalid();
      return;
    }

    if (this.epubWillBeDeleted) {
      const typeName = BookTypeDisplayNames[this.storedBookType!].toLowerCase();
      const confirmed = await this.confirmDialog.confirm({
        title: `Delete the attached ${typeName} file?`,
        message: `Saving this book as ${BookTypeDisplayNames[this.bookType!]} will delete its EPUB file. Are you sure you want to proceed?`,
        confirmLabel: 'Delete file and save',
        danger: true,
        icon: 'trash3',
      });
      if (!confirmed) return;
    }

    // A picked picture is uploaded afterwards and replaces the cover; until
    // then the book keeps the one it has (a new book has none)
    const book = toSlimBook(
      this.addBookForm.getRawValue(),
      this.coverFile ? this.storedCoverUrl : this.coverUrl,
    );

    this.isSaving = true;
    this.serverErrors = [];

    if (this.bookId) {
      this.saveChanges(this.bookId, book);
      return;
    }

    // Own books are physical (OWNER_EBOOKS); the admin side adds shared e-books.
    // Both answer with the new book's id, which the cover upload needs.
    const request: Observable<{ result: number }> =
      this.area === 'my' ? this.myBooks.add(book) : this.bookService.addEbook(book, this.epubFile!);

    request.subscribe({
      next: (res) => this.afterAdd(String(res.result), book.title),
      error: (err) => this.showServerErrors(err, 'The book could not be saved.'),
    });
  }

  // Scrolls the first problem into view and puts the cursor there.
  // After a tick, so the error messages are rendered and the layout is final.
  private focusFirstInvalid(): void {
    const first = this.invalidFields[0];
    if (!first) return;
    setTimeout(() => {
      const target = this.host.nativeElement.querySelector<HTMLElement>(first.focus);
      target?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      target?.focus({ preventScroll: true });
    });
  }

  // The details and the file are separate requests: details first, then the
  // files (EPUB, cover). If only a file fails, the details stay saved and the page says so.
  private saveChanges(id: string, book: SlimBookDto): void {
    const request: Observable<unknown> =
      this.area === 'my'
        ? this.myBooks.update(Number(id), book)
        : this.bookService.updateBook(id, book, this.needsReason ? this.reason : undefined);
    request.subscribe({
      next: () => {
        // The API drops the file when an e-book becomes another type
        this.storedBookType = book.bookType ?? null;
        if (!this.isEbook) this.hasStoredEpub = false;
        this.storedCoverUrl = book.coverImagePath ?? '';

        const uploads: FileUpload[] = [];
        const epub = this.epubRequest(id);
        if (epub) uploads.push({ what: 'epub', request: epub });
        const cover = this.coverRequest(id);
        if (cover) uploads.push({ what: 'cover', request: cover });

        this.runUploads(uploads, (failed) => {
          if (!failed.length) {
            this.finish(`"${book.title}" was saved.`);
            return;
          }
          this.isSaving = false;
          this.bannerTitle =
            failed.length > 1
              ? 'The details were saved, but the EPUB file and the cover image could not be updated.'
              : failed[0].what === 'epub'
                ? 'The details were saved, but the EPUB file could not be updated.'
                : 'The details were saved, but the cover image could not be uploaded.';
          // With both failing, each message says which file it's about
          this.serverErrors = failed.flatMap((f) =>
            serverMessages(f.error).map((m) =>
              failed.length > 1 ? `${f.what === 'epub' ? 'EPUB file' : 'Cover image'}: ${m}` : m,
            ),
          );
        });
      },
      error: (err) => this.showServerErrors(err, 'The book could not be saved.'),
    });
  }

  // A new book exists once it's added, so the page can't stay to try the cover
  // again (a second save would add the book twice). It goes back to the list
  // and says the cover is missing; the cover can be added by editing the book.
  private afterAdd(id: string, title: string): void {
    const cover = this.coverRequest(id);
    const uploads: FileUpload[] = cover ? [{ what: 'cover', request: cover }] : [];
    this.runUploads(uploads, (failed) => {
      this.finish(`"${title}" was added.`);
      if (failed.length) {
        this.toast.error(
          `The cover image could not be uploaded: ${serverMessages(failed[0].error).join(' ')} Edit the book to try again.`,
        );
      }
    });
  }

  // Runs every upload, even when one fails, then hands over the ones that failed
  private runUploads(uploads: FileUpload[], done: (failed: { what: FileUpload['what']; error: unknown }[]) => void): void {
    if (!uploads.length) {
      done([]);
      return;
    }
    forkJoin(
      uploads.map((u) =>
        u.request.pipe(
          map(() => null),
          catchError((error) => of({ what: u.what, error })),
        ),
      ),
    ).subscribe((results) => done(results.filter((r) => r !== null)));
  }

  // The picked picture, to the endpoint for the area. On success the book has the
  // new cover, so a second save (after another file failed) doesn't send it again.
  private coverRequest(id: string): Observable<unknown> | null {
    const cover = this.coverFile;
    if (!cover) return null;
    const request: Observable<{ result: string }> =
      this.area === 'my'
        ? this.myBooks.uploadCover(Number(id), cover.blob, cover.fileName)
        : this.bookService.uploadCover(id, cover.blob, cover.fileName);
    return request.pipe(
      map((res) => {
        this.storedCoverUrl = res.result;
        this.removeCoverFile();
        this.addBookForm.controls.coverImagePath.setValue(res.result);
        return res;
      }),
    );
  }

  // A new file replaces the stored one; otherwise a removed file is deleted.
  // Only shared e-books have files (own books are physical).
  private epubRequest(id: string): Observable<unknown> | null {
    if (!this.isEbook || this.area === 'my') return null;
    if (this.epubFile) return this.bookService.uploadEpub(id, this.epubFile);
    if (this.hasStoredEpub && this.removeStoredEpub) return this.bookService.deleteEpub(id);
    return null;
  }

  // Back to the list the page came from, with a toast saying what happened
  private finish(message: string): void {
    this.isSaving = false;
    this.saved = true;
    this.toast.success(message);
    this.router.navigate([this.backLink]);
  }

  private showServerErrors(err: any, title: string): void {
    this.isSaving = false;
    this.bannerTitle = title;
    this.serverErrors = serverMessages(err);
  }
}
