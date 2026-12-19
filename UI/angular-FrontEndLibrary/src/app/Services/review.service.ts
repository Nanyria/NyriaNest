import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { ApiResponse, BookReview, ReportedReview, ReviewFeed, ReviewFeedQuery, ReviewRequest, UserPageReview } from '../Models/interfaces';
import { ReviewReportReason } from '../Helpers/Enums/enum';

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

  /** A user's reviews, newest first (#188): their user page, or mine with my own user name.
   *  take = only the latest few (the user page's "Recent reviews"). */
  getUserReviews(userName: string, take?: number): Observable<ApiResponse<UserPageReview[]>> {
    const params: Record<string, number> = take ? { take } : {};
    return this.http.get<ApiResponse<UserPageReview[]>>(
      `api/users/${encodeURIComponent(userName)}/reviews`, { params });
  }

  /** Discover > Reviews (#194): filtered, sorted and paged on the server. Unset values are left out. */
  getFeed(query: ReviewFeedQuery): Observable<ApiResponse<ReviewFeed>> {
    let params = new HttpParams();
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null && value !== '' && value !== false) {
        params = params.set(key, String(value));
      }
    }
    return this.http.get<ApiResponse<ReviewFeed>>('api/reviews', { params });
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

  /** #190: report someone else's review, once. Details are required for Other, at most 300 characters. */
  reportReview(reviewId: number, reason: ReviewReportReason, details?: string): Observable<ApiResponse<unknown>> {
    return this.http.post<ApiResponse<unknown>>(`api/reviews/${reviewId}/reports`, { reason, details: details ?? null });
  }

  /** #190, admins: the reviews with open reports, most reported first, then oldest */
  getReportedReviews(): Observable<ApiResponse<ReportedReview[]>> {
    return this.http.get<ApiResponse<ReportedReview[]>>('api/admin/reported-reviews');
  }

  /** #190, admins: keep the review. Its open reports close and nobody is told. */
  keepReportedReview(reviewId: number): Observable<ApiResponse<unknown>> {
    return this.http.post<ApiResponse<unknown>>(`api/admin/reported-reviews/${reviewId}/keep`, null);
  }
}
