import { Component, OnInit, ChangeDetectionStrategy, ElementRef, HostListener, inject } from '@angular/core';
import { ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { Observable, map } from 'rxjs';

import { BookEditorService, FileUpload } from '../../../Services/book-editor.service';
import { HasUnsavedChanges } from '../../../Services/unsaved-changes.guard';
import { ToastService } from '../../../Services/toast.service';
import { ConfirmService } from '../../../Services/confirm.service';
import { AuthService } from '../../../Services/auth.service';
import { OTHER_REASON, REASON_MAX_LENGTH, REASON_PRESETS } from '../../layout/reason-dialog/reason-dialog.component';
import { EditBookDto, SlimBookDto } from '../../../Models/interfaces';
import { CoverPickerComponent } from './cover-picker/cover-picker.component';
import { EpubPickerComponent } from './epub-picker/epub-picker.component';
import { MenuDirective } from '../../layout/menu/menu.directive';
import {
  BookArea,
  BookControlName,
  BookForm,
  BookFormat,
  FIELDS,
  MAX_GENRES,
  FieldRef,
  PreparedCover,
  bookFormValues,
  bookFormats,
  buildBookForm,
  epubFileValidator,
  formatOf,
  formatStorage,
  serverMessages,
  toSlimBook,
} from '../../../Helpers/book-form';
import {
  GenreDisplayNames,
  GenreEnums,
  genreNames,
  LanguageEnums,
  LanguageDisplayNames,
  BookTypeEnums,
  BookTypeDisplayNames,
  languageValues,
  realGenres,
} from '../../../Helpers/Enums/enum';
import { PlaqueTitleComponent } from '../../layout/plaque-title/plaque-title.component';

type LoadState = 'loading' | 'error' | 'ready';

// One page for adding and editing, for own books and admins alike; the route decides:
// /my/owned-books/add, /my/owned-books/:id/edit, /admin/manage-books/add, /admin/manage-books/:id/edit
@Component({
  selector: 'app-addbook',
  standalone: true,
  templateUrl: './addBook.component.html',
  styleUrls: ['./addBook.component.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [ReactiveFormsModule, RouterModule, CoverPickerComponent, EpubPickerComponent, MenuDirective, PlaqueTitleComponent],
})
export class AddBookComponent implements OnInit, HasUnsavedChanges {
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
  // Own books: "34 of 200 MB" under the EPUB picker (#87); null on the admin side
  storageText: string | null = null;

  // Cover: a pasted URL or a picked picture, never both (#37). The picker
  // shrinks a picked picture; it's uploaded after the details are saved.
  // Saving waits while a picture is still being shrunk.
  isPreparingCover = false;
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
    private editor: BookEditorService,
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

    this.addBookForm.controls.bookType.valueChanges.subscribe((type) => {
      // The type dropdown decides the format too (it was a separate choice)
      this.addBookForm.controls.format.setValue(type === null ? null : formatOf(type), { emitEvent: false });
      this.applyEpubRule(type);
    });
    // A type picked up front (one format) needs the rule too
    if (onlyFormat) this.applyEpubRule(this.bookType);

    if (this.bookId) {
      this.loadBook(this.bookId);
    }

    this.editor.storage(this.area).subscribe((s) => (this.storageText = s ? formatStorage(s) : null));
  }

  // The EPUB is required for new e-books only; any other type drops the file
  // (and the picker, with its error). When editing, the details can be saved
  // without one (the catalogue flags it).
  private applyEpubRule(type: BookTypeEnums | null): void {
    const epub = this.addBookForm.controls.epubFile;
    if (type === BookTypeEnums.EBook) {
      epub.setValidators(this.isEdit ? [epubFileValidator] : [Validators.required, epubFileValidator]);
    } else {
      epub.clearValidators();
      epub.setValue(null);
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

  /** Hardcover and Paperback are offered only when the book may be physical */
  get offersPhysical(): boolean {
    return this.formats.includes('physical');
  }

  private loadBook(id: string): void {
    this.loadState = 'loading';
    this.editor.load(this.area, id).subscribe({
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

  // ---------- Genres (#136): chips, 1 to MAX_GENRES ----------

  hasGenre(genre: GenreEnums): boolean {
    return this.addBookForm.controls.genres.value.includes(genre);
  }

  get genresFull(): boolean {
    return this.addBookForm.controls.genres.value.length >= MAX_GENRES;
  }

  /** The dropdown's text: the picked genres A→Z, or a prompt */
  get genresLabel(): string {
    return genreNames(this.addBookForm.controls.genres.value).join(', ') || 'Select genres';
  }

  get genresHint(): string {
    return this.genresFull
      ? `That's ${MAX_GENRES} genres, the most a book can have. Remove one to pick another.`
      : `Pick 1 to ${MAX_GENRES}.`;
  }

  toggleGenre(genre: GenreEnums): void {
    const control = this.addBookForm.controls.genres;
    if (!this.hasGenre(genre) && this.genresFull) return;
    control.setValue(this.hasGenre(genre) ? control.value.filter((g) => g !== genre) : [...control.value, genre]);
    control.markAsDirty();
    control.markAsTouched();
  }

  showError(name: BookControlName): boolean {
    const control = this.addBookForm.controls[name];
    return control.invalid && (control.dirty || control.touched);
  }

  // ---------- Files ----------

  // A file dropped next to a drop area would make the browser open it and
  // throw the form away; outside the drop areas a drop does nothing instead.
  // The drop areas and file cards are in the cover and EPUB pickers.
  @HostListener('window:dragover', ['$event'])
  @HostListener('window:drop', ['$event'])
  preventFileOpen(event: DragEvent): void {
    event.preventDefault();
    const target = event.target as HTMLElement | null;
    if (event.dataTransfer && !target?.closest('.add-book__drop, .add-book__file')) {
      event.dataTransfer.dropEffect = 'none';
    }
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

    // The new book's id is needed for the file uploads
    this.editor.add(this.area, book, this.epubFile).subscribe({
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
    this.editor.update(this.area, id, book, this.needsReason ? this.reason : undefined).subscribe({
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

        this.editor.runUploads(uploads).subscribe((failed) => {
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

  // A new book exists once it's added, so the page can't stay to try a file
  // again (a second save would add the book twice). It goes back to the list
  // and says which file is missing; it can be added by editing the book.
  // A shared e-book's file went with the book itself; an own e-book's is uploaded here (#87).
  private afterAdd(id: string, title: string): void {
    const uploads: FileUpload[] = [];
    const epub = this.area === 'my' ? this.epubRequest(id) : null;
    if (epub) uploads.push({ what: 'epub', request: epub });
    const cover = this.coverRequest(id);
    if (cover) uploads.push({ what: 'cover', request: cover });

    this.editor.runUploads(uploads).subscribe((failed) => {
      this.finish(`"${title}" was added.`);
      for (const f of failed) {
        const file = f.what === 'epub' ? 'EPUB file' : 'cover image';
        this.toast.error(
          `The ${file} could not be uploaded: ${serverMessages(f.error).join(' ')} Edit the book to add it.`,
        );
      }
    });
  }

  // The picked picture. On success the book has the new cover, so a second
  // save (after another file failed) doesn't send it again.
  private coverRequest(id: string): Observable<unknown> | null {
    const cover = this.coverFile;
    if (!cover) return null;
    return this.editor.uploadCover(this.area, id, cover).pipe(
      map((res) => {
        this.storedCoverUrl = res.result;
        // The picker drops its preview when the picture is emptied
        this.addBookForm.controls.coverFile.setValue(null);
        this.addBookForm.controls.coverImagePath.setValue(res.result);
        return res;
      }),
    );
  }

  // A new file replaces the stored one; otherwise a removed file is deleted.
  // Own e-books and shared ones both have files (#87).
  private epubRequest(id: string): Observable<unknown> | null {
    if (!this.isEbook) return null;
    if (this.epubFile) return this.editor.uploadEpub(this.area, id, this.epubFile);
    if (this.hasStoredEpub && this.removeStoredEpub) return this.editor.deleteEpub(this.area, id);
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
