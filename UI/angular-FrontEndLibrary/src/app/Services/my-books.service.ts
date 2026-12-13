import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { ApiResponse, EbookStorageDto, MyBook, SlimBookDto, StatusHistoryItem } from '../Models/interfaces';

// The signed-in user's own books (#83): every call to api/my/books.
// Someone else's book or a shared-library book gives 404.
@Injectable({ providedIn: 'root' })
export class MyBooksService {
  private http = inject(HttpClient);
  private apiUrl = '/api/my/books';

  getAll(): Observable<ApiResponse<MyBook[]>> {
    return this.http.get<ApiResponse<MyBook[]>>(this.apiUrl);
  }

  get(bookId: number): Observable<ApiResponse<MyBook>> {
    return this.http.get<ApiResponse<MyBook>>(`${this.apiUrl}/${bookId}`);
  }

  // How much of my e-book storage my EPUB files use, e.g. "34 of 200 MB" (#87)
  getStorage(): Observable<ApiResponse<EbookStorageDto>> {
    return this.http.get<ApiResponse<EbookStorageDto>>(`${this.apiUrl}/storage`);
  }

  // Paperbacks, hardcovers and e-books (#87); an e-book's file is uploaded after it's
  // made. The result is the new book's id
  add(book: SlimBookDto): Observable<ApiResponse<number>> {
    return this.http.post<ApiResponse<number>>(this.apiUrl, book);
  }

  update(bookId: number, book: SlimBookDto): Observable<ApiResponse<unknown>> {
    return this.http.put<ApiResponse<unknown>>(`${this.apiUrl}/${bookId}`, book);
  }

  // Uploads a cover for my own book; the result is its URL, already saved on the book
  uploadCover(bookId: number, cover: Blob, fileName: string): Observable<ApiResponse<string>> {
    const form = new FormData();
    form.append('file', cover, fileName);
    return this.http.put<ApiResponse<string>>(`${this.apiUrl}/${bookId}/cover`, form);
  }

  // A book lent to someone by name needs confirmLent, or the API answers 409
  delete(bookId: number, confirmLent = false): Observable<ApiResponse<unknown>> {
    return this.http.delete<ApiResponse<unknown>>(`${this.apiUrl}/${bookId}`, { body: { confirmLent } });
  }

  // Newest first
  getHistory(bookId: number): Observable<ApiResponse<StatusHistoryItem[]>> {
    return this.http.get<ApiResponse<StatusHistoryItem[]>>(`${this.apiUrl}/${bookId}/history`);
  }

  // Dates as "yyyy-MM-dd"; lentOn may not be in the future. dueDate (#133): not before lentOn;
  // left out = lentOn + 1 month
  lend(bookId: number, borrowerName: string, lentOn: string, dueDate?: string): Observable<ApiResponse<unknown>> {
    return this.http.post<ApiResponse<unknown>>(`${this.apiUrl}/${bookId}/lend`, { borrowerName, lentOn, dueDate });
  }

  // The owner moves the due date of an ongoing loan (#133), "yyyy-MM-dd", not before the lend date
  changeDueDate(bookId: number, dueDate: string): Observable<ApiResponse<unknown>> {
    return this.http.put<ApiResponse<unknown>>(`${this.apiUrl}/${bookId}/due-date`, { dueDate });
  }

  // The friend's extension request (#149). Approving sets the due date, "yyyy-MM-dd" (the
  // requested day unless the owner picks another); declining keeps it. No open request: 409.
  approveExtension(bookId: number, dueDate: string): Observable<ApiResponse<unknown>> {
    return this.http.put<ApiResponse<unknown>>(`${this.apiUrl}/${bookId}/extension/approve`, { dueDate });
  }

  declineExtension(bookId: number): Observable<ApiResponse<unknown>> {
    return this.http.put<ApiResponse<unknown>>(`${this.apiUrl}/${bookId}/extension/decline`, {});
  }

  markReturned(bookId: number, returnedOn: string): Observable<ApiResponse<unknown>> {
    return this.http.post<ApiResponse<unknown>>(`${this.apiUrl}/${bookId}/return`, { returnedOn });
  }

  // #134: ends any loan. lostByFriend and returnedFirst only count for a lent book and
  // can't both be set (400); notes is added to the history row
  markLost(bookId: number, body: { lostByFriend?: boolean; returnedFirst?: boolean; notes?: string } = {}): Observable<ApiResponse<unknown>> {
    return this.http.post<ApiResponse<unknown>>(`${this.apiUrl}/${bookId}/lost`, body);
  }

  // #134: found again, whoever marked it lost; the API answers 400 if it isn't lost
  markFound(bookId: number): Observable<ApiResponse<unknown>> {
    return this.http.post<ApiResponse<unknown>>(`${this.apiUrl}/${bookId}/found`, {});
  }
}
