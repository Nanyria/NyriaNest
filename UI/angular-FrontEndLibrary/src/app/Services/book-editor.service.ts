import { Injectable, inject } from '@angular/core';
import { Observable, catchError, forkJoin, map, of } from 'rxjs';
import { ApiResponse, EbookStorageDto, EditBookDto, SlimBookDto } from '../Models/interfaces';
import { BookArea, PreparedCover } from '../Helpers/book-form';
import { BookService } from './book.services';
import { MyBooksService } from './my-books.service';

// A file request made after the details are saved, and one that failed
export type FileUpload = { what: 'epub' | 'cover'; request: Observable<unknown> };
export type FailedUpload = { what: FileUpload['what']; error: unknown };

// The Add book page's API calls, by area: 'my' = the user's own books
// (MyBooksService, api/my/books), 'admin' = Manage books (BookService, api/Book).
// The page doesn't need to know which API it talks to.
@Injectable({ providedIn: 'root' })
export class BookEditorService {
  private books = inject(BookService);
  private myBooks = inject(MyBooksService);

  load(area: BookArea, id: string): Observable<{ isSuccess: boolean; result: Omit<EditBookDto, 'bookId'> }> {
    return area === 'my' ? this.myBooks.get(Number(id)) : this.books.getBookById(id);
  }

  // 'my' sends no file: an own e-book's file is uploaded after the book is made.
  // The admin side adds shared e-books, which need one. Both answer with the new book's id.
  add(area: BookArea, book: SlimBookDto, epub: File | null): Observable<{ result: number }> {
    return area === 'my' ? this.myBooks.add(book) : this.books.addEbook(book, epub!);
  }

  // The reason is only sent when an admin edits someone else's book
  update(area: BookArea, id: string, book: SlimBookDto, reason?: string): Observable<unknown> {
    return area === 'my' ? this.myBooks.update(Number(id), book) : this.books.updateBook(id, book, reason);
  }

  // The result is the cover's URL, already saved on the book
  uploadCover(area: BookArea, id: string, cover: PreparedCover): Observable<ApiResponse<string>> {
    return area === 'my'
      ? this.myBooks.uploadCover(Number(id), cover.blob, cover.fileName)
      : this.books.uploadCover(id, cover.blob, cover.fileName);
  }

  // Both areas use api/Book/{id}/epub: the API lets the owner change their own
  // e-book's file and admins the shared library's (#87). The area is kept so the
  // page calls every method the same way.
  uploadEpub(_area: BookArea, id: string, file: File): Observable<unknown> {
    return this.books.uploadEpub(id, file);
  }

  deleteEpub(_area: BookArea, id: string): Observable<unknown> {
    return this.books.deleteEpub(id);
  }

  // How much of my e-book storage my files use (#87). Only own books have a limit,
  // so 'admin' gives null; so does a failed call (it's only information).
  storage(area: BookArea): Observable<EbookStorageDto | null> {
    if (area !== 'my') return of(null);
    return this.myBooks.getStorage().pipe(
      map((res) => (res.isSuccess ? res.result : null)),
      catchError(() => of(null)),
    );
  }

  // Runs every upload, even when one fails, then gives the ones that failed
  runUploads(uploads: FileUpload[]): Observable<FailedUpload[]> {
    if (!uploads.length) return of([]);
    return forkJoin(
      uploads.map((u) =>
        u.request.pipe(
          map(() => null),
          catchError((error) => of({ what: u.what, error })),
        ),
      ),
    ).pipe(map((results) => results.filter((r): r is FailedUpload => r !== null)));
  }
}
