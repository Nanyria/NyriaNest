import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { ApiResponse, BookReview, ReviewRequest } from '../Models/interfaces';

// Reviews and ratings (#187). They belong to the book's work (same title and author), so every
// copy of a book shows the same reviews. Ratings are half stars, 1–10.
@Injectable({
  providedIn: 'root',
})
export class ReviewService {
  private http = inject(HttpClient);

  /** Everyone's reviews of the book's work, newest first (no login needed) */
  getBookReviews(bookId: number | string): Observable<ApiResponse<BookReview[]>> {
    return this.http.get<ApiResponse<BookReview[]>>(`api/books/${bookId}/reviews`);
  }

  /** A new review by me (a reread gets one more): stars required, words optional */
  createReview(bookId: number | string, body: ReviewRequest): Observable<ApiResponse<BookReview>> {
    return this.http.post<ApiResponse<BookReview>>(`api/books/${bookId}/reviews`, body);
  }

  /** Change one of my reviews (author only) */
  editReview(reviewId: number, body: ReviewRequest): Observable<ApiResponse<BookReview>> {
    return this.http.put<ApiResponse<BookReview>>(`api/reviews/${reviewId}`, body);
  }

  /** Delete one of my reviews (author only) */
  deleteReview(reviewId: number): Observable<ApiResponse<unknown>> {
    return this.http.delete<ApiResponse<unknown>>(`api/reviews/${reviewId}`);
  }
}
