import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { ApiResponse, CreateReviewItemDto, MyLoan, PastLoan, ReviewItemDto, RatingItemDto } from '../Models/interfaces';
import { CreateUserDto } from '../Models/interfaces';

// Every action applies to the logged-in user: the API takes the user from the
// token the auth interceptor sends, so no user ID goes in the URL.
@Injectable({
  providedIn: 'root',
})
export class UserActionsService {
private apiUrl = 'api/UserActions'; // Base URL for the User API

  constructor(private http: HttpClient) {}
  // Add a new user
  // Deletes the logged-in user's account (#90): anonymised, shown as "Deleted user".
  // 400 for a wrong password, 403 for a SuperAdmin; afterwards the token no longer works.
  deleteMyAccount(password: string): Observable<ApiResponse<unknown>> {
    return this.http.delete<ApiResponse<unknown>>(`${this.apiUrl}/me`, { body: { password } });
  }

  addUser(user: CreateUserDto): Observable<any> {
    return this.http.post<any>(this.apiUrl, user);
  }
  // Reserve a book
  reserveBook(bookId: string): Observable<any> {
    return this.http.put<any>(`${this.apiUrl}/reserve/${bookId}`, {});
  }

  // Unreserve a book
  unreserveBook(bookId: string): Observable<any> {
    return this.http.put<any>(`${this.apiUrl}/unreserve/${bookId}`, {});
  }

  // My current loans (shared-library and friends' books)
  getBorrowedBooks(): Observable<ApiResponse<MyLoan[]>> {
    return this.http.get<ApiResponse<MyLoan[]>>(`${this.apiUrl}/checkedout`);
  }

  // The friends' books I've given back, newest return first (#85 10e)
  getLoanHistory(): Observable<ApiResponse<PastLoan[]>> {
    return this.http.get<ApiResponse<PastLoan[]>>(`${this.apiUrl}/loan-history`);
  }

  // Tell the owner I've returned a friend's book (#85). returnedOn: 'YYYY-MM-DD',
  // from the day I borrowed it up to today; left out = today. Reporting again changes the date.
  reportReturned(bookId: number, returnedOn?: string): Observable<ApiResponse<unknown>> {
    return this.http.put<ApiResponse<unknown>>(`${this.apiUrl}/report-returned/${bookId}`,
      returnedOn ? { returnedOn } : {});
  }

  // Request an extension of a friend's book until dueDate, 'YYYY-MM-DD', after the
  // current due date (#149). Requesting again replaces the date; the owner is told each time.
  requestExtension(bookId: number, dueDate: string): Observable<ApiResponse<unknown>> {
    return this.http.put<ApiResponse<unknown>>(`${this.apiUrl}/request-extension/${bookId}`, { dueDate });
  }

  // To add - list of reserved books
  getReservedBooks(): Observable<any> {
    return this.http.get<any>(`${this.apiUrl}/reserved`);
  }

  // Reviews
  getUserReviews(): Observable<any> {
    return this.http.get<any>(`${this.apiUrl}/reviews`);
  }

  addReview(review: CreateReviewItemDto): Observable<any> {
  return this.http.post<any>(`${this.apiUrl}/newReview`, review);
  }

  editReview(reviewId: string, review: ReviewItemDto): Observable<any> {
    return this.http.put<any>(`${this.apiUrl}/editReview/${reviewId}`, review);
  }
  deleteReview(reviewId: string): Observable<any> {
    return this.http.delete<any>(`${this.apiUrl}/deleteReview/${reviewId}`);
  }
  // Ratings
  editRating(reviewId: string, rating: RatingItemDto): Observable<any> {
    return this.http.put<any>(`${this.apiUrl}/editRating/${reviewId}`, rating);
  }

  deleteRating(reviewId: string): Observable<any> {
    return this.http.delete<any>(`${this.apiUrl}/deleteRating/${reviewId}`);
  }

  // Favorites
  getUserFavorites(): Observable<any> {
    return this.http.get<any>(`${this.apiUrl}/favorites`);
  }
  addToFavorites(bookId: string): Observable<any> {
    return this.http.put<any>(`${this.apiUrl}/favorite/${bookId}`, {});
  }
  removeFromFavorites(bookId: string): Observable<any> {
    return this.http.delete<any>(`${this.apiUrl}/unfavorite/${bookId}`);
  }
  // Updates the logged-in user. Changing password or email also needs currentPassword.
  updateUser(user: any): Observable<any> {
    return this.http.put<any>(`${this.apiUrl}/update`, user);
  }

  // Uploads my own profile picture; the result is its URL, which is now my picture
  uploadProfilePicture(picture: Blob, fileName: string): Observable<{ isSuccess: boolean; result: string }> {
    const form = new FormData();
    form.append('file', picture, fileName);
    return this.http.post<{ isSuccess: boolean; result: string }>(`${this.apiUrl}/avatar`, form);
  }
}
