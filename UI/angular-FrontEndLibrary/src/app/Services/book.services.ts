//book.services.ts

import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import {
  AdminBook,
  ApiResponse,
  EditBookDto,
  CatalogueQuery,
  PagedResult,
  SlimBookDto,
  StatusHistoryItem,
} from '../Models/interfaces';
import { BookStatusEnum } from '../Helpers/Enums/enum';

@Injectable({
  providedIn: 'root',
})
export class BookService {
  private apiUrl = '/api/Book'; // Use relative URL

  constructor(private http: HttpClient) {}

  getBookById(bookID: string): Observable<{ isSuccess: boolean; result: EditBookDto }> {
    return this.http.get<{ isSuccess: boolean; result: EditBookDto }>(`${this.apiUrl}/${bookID}`);
  }

  addBook(book: SlimBookDto): Observable<any> {
    return this.http.post<any>(this.apiUrl, book);
  }

  // Creates an e-book and stores its EPUB in one request (multipart form data)
  addEbook(book: SlimBookDto, file: File): Observable<any> {
    const formData = new FormData();
    Object.entries(book).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== '') {
        formData.append(key, String(value));
      }
    });
    formData.append('file', file, file.name);
    return this.http.post<any>(`${this.apiUrl}/ebook`, formData);
  }

  // reason: required by the API when the book is someone else's (BookEditRequest)
  updateBook(bookID: string, updatedBook: SlimBookDto, reason?: string): Observable<any> {
    return this.http.put<any>(`${this.apiUrl}/${bookID}`, { ...updatedBook, reason });
  }

  // Adds an EPUB to an existing e-book, or replaces the one it has
  uploadEpub(bookID: string, file: File): Observable<ApiResponse<string>> {
    const formData = new FormData();
    formData.append('file', file, file.name);
    return this.http.post<ApiResponse<string>>(`${this.apiUrl}/${bookID}/epub`, formData);
  }

  // Uploads a cover for any book (admin); the result is its URL, already saved on the book
  uploadCover(bookID: string, cover: Blob, fileName: string): Observable<ApiResponse<string>> {
    const formData = new FormData();
    formData.append('file', cover, fileName);
    return this.http.put<ApiResponse<string>>(`${this.apiUrl}/${bookID}/cover`, formData);
  }

  // The EPUB as a file; through HttpClient so the login token goes along
  downloadEpub(bookID: string): Observable<Blob> {
    return this.http.get(`${this.apiUrl}/${bookID}/epub`, { responseType: 'blob' });
  }

  // The EPUB for the in-app reader (#27): anyone who can read it, not only those who may download
  readEpub(bookID: string): Observable<ArrayBuffer> {
    return this.http.get(`${this.apiUrl}/${bookID}/epub/read`, { responseType: 'arraybuffer' });
  }

  deleteEpub(bookID: string): Observable<ApiResponse<boolean>> {
    return this.http.delete<ApiResponse<boolean>>(`${this.apiUrl}/${bookID}/epub`);
  }

  // Admin catalogue: search, filters, sorting and paging all happen on the server.
  // Empty values are left out so the URL only carries what's set.
  getCatalogue(query: CatalogueQuery): Observable<ApiResponse<PagedResult<AdminBook>>> {
    let params = new HttpParams();
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null && value !== '') {
        params = params.set(key, String(value));
      }
    }
    return this.http.get<ApiResponse<PagedResult<AdminBook>>>(`${this.apiUrl}/catalogue`, { params });
  }

  // Lost/Removed win over loans and reservations until an admin clears them
  setAdminStatus(
    bookId: number,
    status: BookStatusEnum.Lost | BookStatusEnum.Removed,
    notes?: string,
  ): Observable<ApiResponse<unknown>> {
    return this.http.put<ApiResponse<unknown>>(`${this.apiUrl}/${bookId}/admin-status`, { status, notes });
  }

  // notes: the reason, required by the API when the book is someone else's
  clearAdminStatus(bookId: number, notes?: string): Observable<ApiResponse<unknown>> {
    return this.http.delete<ApiResponse<unknown>>(`${this.apiUrl}/${bookId}/admin-status`, {
      body: { notes },
    });
  }

  // An admin putting right a loan on someone's book (#83, #133, #149), from the user details
  // page (#63). Each takes a reason, which goes to the owner and the borrower. Dates are "yyyy-MM-dd".
  adminReturn(bookId: number, reason: string, returnedOn?: string): Observable<ApiResponse<unknown>> {
    return this.http.post<ApiResponse<unknown>>(`${this.apiUrl}/${bookId}/return`, { reason, returnedOn: returnedOn ?? null });
  }

  adminChangeDueDate(bookId: number, dueDate: string, reason: string): Observable<ApiResponse<unknown>> {
    return this.http.put<ApiResponse<unknown>>(`${this.apiUrl}/${bookId}/due-date`, { dueDate, reason });
  }

  // dueDate left out: the date the borrower asked for
  adminApproveExtension(bookId: number, reason: string, dueDate?: string): Observable<ApiResponse<unknown>> {
    return this.http.put<ApiResponse<unknown>>(`${this.apiUrl}/${bookId}/extension/approve`, { dueDate: dueDate ?? null, reason });
  }

  adminDeclineExtension(bookId: number, reason: string): Observable<ApiResponse<unknown>> {
    return this.http.put<ApiResponse<unknown>>(`${this.apiUrl}/${bookId}/extension/decline`, { reason });
  }

  // Moderation (#50): remove anyone's review, or only its rating; the author is told the reason
  removeReviewAsAdmin(reviewId: number, reason: string): Observable<ApiResponse<unknown>> {
    return this.http.delete<ApiResponse<unknown>>(`${this.apiUrl}/reviews/${reviewId}`, { body: { reason } });
  }

  removeRatingAsAdmin(reviewId: number, reason: string): Observable<ApiResponse<unknown>> {
    return this.http.delete<ApiResponse<unknown>>(`${this.apiUrl}/reviews/${reviewId}/rating`, { body: { reason } });
  }

  // reason: required when the book is someone else's.
  // confirmLent: delete a book marked as lent to a name anyway (the loan goes too).
  deleteBook(bookID: string, options: { reason?: string; confirmLent?: boolean } = {}): Observable<any> {
    return this.http.delete<any>(`${this.apiUrl}/${bookID}`, { body: options });
  }

  getBookHistory(bookID: string): Observable<{ isSuccess: boolean; result: StatusHistoryItem[] }> {
    return this.http.get<{ isSuccess: boolean; result: StatusHistoryItem[] }>(
      `${this.apiUrl}/history/${bookID}`
    );
  }
}
