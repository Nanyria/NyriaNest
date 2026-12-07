import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import {
  AdminUserDetails,
  ApiResponse,
  CreateAdminUserDto,
  FriendsOverview,
  PagedResult,
  UserActivityItem,
  UserActivityType,
  UserDto,
  UserReview,
} from '../Models/interfaces';

@Injectable({
  providedIn: 'root',
})
export class UserService {
private apiUrl = 'api/User'; // Base URL for the User API

  constructor(private http: HttpClient) {}

  // Get all users
  getAllUsers(): Observable<{ isSuccess: boolean; result: UserDto[] }> {
    return this.http.get<{ isSuccess: boolean; result: UserDto[] }>(this.apiUrl);
  }

  // Get user by ID (admin only)
  getUserById(userId: string): Observable<{ isSuccess: boolean; result: UserDto }> {
    return this.http.get<{ isSuccess: boolean; result: UserDto }>(`${this.apiUrl}/${userId}`);
  }

  // The same answer, typed for the user details page (#63): profile, loans and reservations
  getUserDetails(userId: string): Observable<ApiResponse<AdminUserDetails>> {
    return this.http.get<ApiResponse<AdminUserDetails>>(`${this.apiUrl}/${userId}`);
  }

  // A user's timeline, newest first, one page at a time; type left out = everything (#50)
  getUserHistory(userId: string, type: UserActivityType | null, page: number, pageSize: number): Observable<ApiResponse<PagedResult<UserActivityItem>>> {
    let params = new HttpParams().set('page', page).set('pageSize', pageSize);
    if (type) params = params.set('type', type);
    return this.http.get<ApiResponse<PagedResult<UserActivityItem>>>(`${this.apiUrl}/history/${userId}`, { params });
  }

  // A user's reviews and ratings, newest first (#50)
  getUserReviews(userId: string): Observable<ApiResponse<UserReview[]>> {
    return this.http.get<ApiResponse<UserReview[]>>(`${this.apiUrl}/${userId}/reviews`);
  }

  // A user's friends, pending requests and sharing limits, read-only (#168)
  getUserFriends(userId: string): Observable<ApiResponse<FriendsOverview>> {
    return this.http.get<ApiResponse<FriendsOverview>>(`${this.apiUrl}/${userId}/friends`);
  }

  // The logged-in user's own profile, for every role (the user comes from the token)
  getMe(): Observable<{ isSuccess: boolean; result: UserDto }> {
    return this.http.get<{ isSuccess: boolean; result: UserDto }>('api/UserActions/me');
  }



  // Create an admin user (SuperAdmin only); the answer is the new user, without the password
  createAdminUser(adminUser: CreateAdminUserDto): Observable<ApiResponse<UserDto>> {
    return this.http.post<ApiResponse<UserDto>>(`${this.apiUrl}/create-admin`, adminUser);
  }

  // Update a user as an admin
  updateUserAsAdmin(userId: string, user: any): Observable<any> {
    return this.http.put<any>(`${this.apiUrl}/updateAsAdmin/${userId}`, user);
  }

  // Delete a user
  deleteUser(userId: string): Observable<any> {
    return this.http.delete<any>(`${this.apiUrl}/${userId}`);
  }
}