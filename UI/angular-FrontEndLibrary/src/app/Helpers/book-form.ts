import { AbstractControl, FormControl, FormGroup, ValidationErrors, ValidatorFn, Validators } from '@angular/forms';
import { EbookStorageDto, EditBookDto, SlimBookDto } from '../Models/interfaces';
import { OTHER_REASON, REASON_MAX_LENGTH } from '../components/layout/reason-dialog/reason-dialog.component';
import { BookTypeEnums, GenreEnums, LanguageEnums } from './Enums/enum';
import { notBlank } from './validators';

// The Add book page's form rules: what the form holds, how a loaded book fills
// it and how it becomes the DTO the API takes. The page itself is AddBookComponent.

export type BookFormat = 'physical' | 'digital';

// Where the page was opened from decides where the book goes (route data "area"):
// 'my'    = the user's own books (api/my/books), from My owned books, for everyone;
// 'admin' = Manage books: adding puts an e-book in the shared library, editing
//           works on any book through api/Book.
export type BookArea = 'my' | 'admin';

// The formats a book can have, by whose it is. One format means no Physical/Digital choice.
// Owners can have e-books too (#87): Physical/Digital shows on /my/owned-books/add.
const OWNED_FORMATS: BookFormat[] = ['physical', 'digital'];
const SHARED_FORMATS: BookFormat[] = ['digital']; // the shared library has e-books only

/**
 * The formats a book may have. The API's type rules go by whose book it is, not
 * by who's editing: an admin editing someone's own book gets the owner's formats.
 * Adding (no book yet): by area.
 */
export function bookFormats(area: BookArea, ownerId?: string | null): BookFormat[] {
  return area === 'my' || ownerId ? OWNED_FORMATS : SHARED_FORMATS;
}

/** The format a type belongs to */
export function formatOf(type: BookTypeEnums): BookFormat {
  return type === BookTypeEnums.EBook || type === BookTypeEnums.Audiobook ? 'digital' : 'physical';
}

/** The type a format starts on when it's picked */
export function firstType(format: BookFormat): BookTypeEnums {
  return format === 'physical' ? BookTypeEnums.Hardcover : BookTypeEnums.EBook;
}

const MAX_EPUB_SIZE = 100 * 1024 * 1024; // same limit as the API's Ebooks:MaxFileSizeMb

/** A file's size for people: "2.4 MB", or "350 KB" under a megabyte (never "0 KB") */
export function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** My e-book storage as "34 of 200 MB", or short "34/200 MB" (#87). Whole MB, rounded up,
 *  so a small file isn't "0 MB". */
export function formatStorage(storage: EbookStorageDto, short = false): string {
  const mb = 1024 * 1024;
  return `${Math.ceil(storage.usedBytes / mb)}${short ? '/' : ' of '}${Math.round(storage.limitBytes / mb)} MB`;
}

// Checks name and size only; the server still validates the EPUB signature
export function epubFileError(file: File): string | null {
  if (!file.name.toLowerCase().endsWith('.epub')) {
    return 'Only .epub files are allowed.';
  }
  if (file.size > MAX_EPUB_SIZE) {
    return 'The file is larger than 100 MB.';
  }
  return null;
}

export function epubFileValidator(control: AbstractControl): ValidationErrors | null {
  const file = control.value as File | null;
  if (!file) return null;
  const error = epubFileError(file);
  return error ? { epubFile: error } : null;
}

// A picked cover, shrunk and ready to upload; name is the picked file's own name
export type PreparedCover = { blob: Blob; fileName: string; name: string };

export type BookForm = FormGroup<{
  // UI only: decides which book types are offered, never sent to the API
  format: FormControl<BookFormat | null>;
  bookType: FormControl<BookTypeEnums | null>;
  title: FormControl<string>;
  author: FormControl<string>;
  publicationYear: FormControl<string>;
  // #136: 1 to MAX_GENRES, picked in a dropdown with checkboxes
  genres: FormControl<GenreEnums[]>;
  language: FormControl<LanguageEnums | null>;
  bookDescription: FormControl<string>;
  coverImagePath: FormControl<string>;
  // The picked cover, shrunk and ready to upload
  coverFile: FormControl<PreparedCover | null>;
  epubFile: FormControl<File | null>;
  // Edit mode: the admin removed the stored EPUB; it's deleted on save
  removeStoredEpub: FormControl<boolean>;
  // Someone else's book: a preset, or "Other" and their own words
  reasonPreset: FormControl<string>;
  reasonOther: FormControl<string>;
}>;

export type BookControlName = keyof BookForm['controls'];
export type BookFormValues = ReturnType<BookForm['getRawValue']>;

// A required field: the form controls behind it, and what to focus when it's wrong
export interface FieldRef {
  controls: BookControlName[];
  focus: string;
}

// In page order. Format and type count as one field, since one choice fixes both.
export const FIELDS: FieldRef[] = [
  { controls: ['format', 'bookType'], focus: '#bookType' },
  { controls: ['title'], focus: '#title' },
  { controls: ['author'], focus: '#author' },
  { controls: ['publicationYear'], focus: '#publicationYear' },
  { controls: ['genres'], focus: '#genres' },
  { controls: ['language'], focus: '#language' },
  { controls: ['epubFile'], focus: '.add-book__files .add-book__file-input' },
  // Only required when an admin edits someone else's book
  { controls: ['reasonPreset'], focus: '#reasonPreset' },
  { controls: ['reasonOther'], focus: '#reasonOther' },
];

/**
 * An empty form. With only one possible format (adding), that format and its
 * first type are picked up front. The EPUB rule depends on the page's state,
 * so the page sets it.
 */
/** #136: the most genres a book can have (the API checks it too) */
export const MAX_GENRES = 4;

export function buildBookForm(onlyFormat: BookFormat | null): BookForm {
  const text = (validators: ValidatorFn[] = []) => new FormControl('', { nonNullable: true, validators });
  const form: BookForm = new FormGroup({
    format: new FormControl<BookFormat | null>(onlyFormat, Validators.required),
    bookType: new FormControl<BookTypeEnums | null>(onlyFormat ? firstType(onlyFormat) : null, Validators.required),
    title: text([Validators.required, Validators.maxLength(100)]),
    author: text([Validators.required, Validators.maxLength(75)]),
    publicationYear: text([Validators.required, Validators.pattern('^[0-9]{4}$')]),
    // required and maxLength both work on an array's length
    genres: new FormControl<GenreEnums[]>([], { nonNullable: true, validators: [Validators.required, Validators.maxLength(MAX_GENRES)] }),
    language: new FormControl<LanguageEnums | null>(LanguageEnums.English, Validators.required),
    bookDescription: text(),
    coverImagePath: text(),
    coverFile: new FormControl<PreparedCover | null>(null),
    epubFile: new FormControl<File | null>(null),
    removeStoredEpub: new FormControl(false, { nonNullable: true }),
    // No validators until the book is loaded and turns out to need a reason
    reasonPreset: text(),
    reasonOther: text([Validators.maxLength(REASON_MAX_LENGTH)]),
  });

  // "Other" needs words of its own; whitespace doesn't count
  form.controls.reasonPreset.valueChanges.subscribe((preset) => {
    const other = form.controls.reasonOther;
    other.setValidators(
      preset === OTHER_REASON
        ? [Validators.maxLength(REASON_MAX_LENGTH), notBlank]
        : Validators.maxLength(REASON_MAX_LENGTH),
    );
    other.updateValueAndValidity({ emitEvent: false });
  });

  return form;
}

/**
 * What a loaded book puts in the form (for reset(), so the values count as
 * unchanged). Old books may lack a genre, language or type; those start empty
 * so the user picks one. An old book without a type, where only one format is
 * possible, starts on that format.
 */
export function bookFormValues(book: Omit<EditBookDto, 'bookId'>, formats: BookFormat[]): BookFormValues {
  const type = book.bookType === BookTypeEnums.Undefined ? null : book.bookType;
  const digital = type === BookTypeEnums.EBook || type === BookTypeEnums.Audiobook;
  const format: BookFormat | null =
    type === null ? (formats.length === 1 ? formats[0] : null) : digital ? 'digital' : 'physical';
  return {
    format,
    bookType: type,
    title: book.title,
    author: book.author,
    publicationYear: String(book.publicationYear),
    genres: book.genres.filter((g) => g !== GenreEnums.None),
    language: book.language === LanguageEnums.Undefined ? null : book.language,
    bookDescription: book.bookDescription ?? '',
    coverImagePath: book.coverImagePath ?? '',
    coverFile: null,
    epubFile: null,
    removeStoredEpub: false,
    reasonPreset: '',
    reasonOther: '',
  };
}

/** The book the API takes, from a valid form. The cover is decided by the page. */
export function toSlimBook(value: BookFormValues, coverImagePath: string): SlimBookDto {
  return {
    title: value.title.trim(),
    author: value.author.trim(),
    genres: [...value.genres],
    bookType: Number(value.bookType) as BookTypeEnums,
    language: Number(value.language) as LanguageEnums,
    publicationYear: value.publicationYear,
    bookDescription: value.bookDescription.trim() || undefined,
    coverImagePath: coverImagePath || undefined,
  };
}

// The API's own messages, or a general one when it sent none
export function serverMessages(err: any): string[] {
  const messages: string[] = err?.error?.errorMessages ?? [];
  return messages.length ? messages : ['Something went wrong. Please try again.'];
}
