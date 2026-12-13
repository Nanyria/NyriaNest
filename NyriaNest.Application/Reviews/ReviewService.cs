using AutoMapper;
using Microsoft.EntityFrameworkCore;
using NyriaNest.Application.Common;
using NyriaNest.Application.DTOs.Reviews;
using NyriaNest.Application.Interfaces;
using NyriaNest.Application.Notifications;
using NyriaNest.Domain.Entities;
using NyriaNest.Domain.Rules;
using System.Net;

namespace NyriaNest.Application.Reviews
{
    public interface IReviewService
    {
        Task<APIResponse<List<BookReviewDto>>> GetBookReviewsAsync(int bookId, string? userId);
        // #188: a user's reviews for their user page (and mine), newest first; take = only the
        // latest few. viewerId = who is asking: a copy they can't see has no book id.
        Task<APIResponse<List<UserReviewDto>>> GetUserReviewsAsync(string userName, string viewerId, int? take);
        // #50: any user's reviews for admins, newest first; none is an empty list
        Task<APIResponse<List<ReviewItemDto>>> GetUserReviewsAsAdminAsync(string userId);
        // userId = who is asking, from the token. Reviews are of the book's work (#187).
        Task<APIResponse<BookReviewDto>> CreateReviewAsync(string userId, int bookId, ReviewRequestDto request);
        // Only the review's author may change or delete it.
        Task<APIResponse<BookReviewDto>> EditReviewAsync(string userId, int reviewId, ReviewRequestDto request);
        Task<APIResponse<ReviewItemDto>> RemoveReviewItemAsync(string userId, int reviewId);

        // Moderation (#50): an admin removes anyone's review, with a reason the author is told.
        // Admins remove; they don't edit other people's reviews. The stars are part of the review
        // since #187, so there's no removing only the rating.
        Task<APIResponse<ReviewItemDto>> RemoveReviewAsAdminAsync(int reviewId, string? reason);
    }

    /// <summary>
    /// Reviews and their ratings: a book's reviews, the user's own reviews, and
    /// creating, editing and removing them. Moved out of UserActionsService and
    /// BookService (#116). Since #187 a review is of the work, not the copy, and its
    /// stars (half stars, 1-10) are part of it.
    /// </summary>
    public class ReviewService : IReviewService
    {
        private readonly IUserRepo _userRepo;
        private readonly IBookRepo _bookRepo;
        private readonly IAppDbContext _dbContext;
        private readonly IMapper _mapper;
        private readonly INotificationService _notifications;

        public ReviewService(IUserRepo userRepo, IBookRepo bookRepo, IAppDbContext dbContext, IMapper mapper,
            INotificationService notifications)
        {
            _userRepo = userRepo;
            _bookRepo = bookRepo;
            _dbContext = dbContext;
            _mapper = mapper;
            _notifications = notifications;
        }

        // userId null = a visitor. Everyone's reviews of the book's work, newest first (#187).
        public async Task<APIResponse<List<BookReviewDto>>> GetBookReviewsAsync(int bookId, string? userId)
        {
            var response = new APIResponse<List<BookReviewDto>>
            {
                IsSuccess = false,
                StatusCode = HttpStatusCode.BadRequest
            };

            // A book you can't see looks missing (#83)
            var book = await _bookRepo.GetVisibleByIdAsync(bookId, userId);
            if (book == null)
            {
                response.ErrorMessages.Add("Book not found.");
                response.StatusCode = HttpStatusCode.NotFound;
                return response;
            }
            var reviews = await _dbContext.ReviewItems
                .Include(r => r.User)
                .Where(r => r.WorkId == book.WorkId)
                .OrderByDescending(r => r.CreatedAt).ThenByDescending(r => r.Id)
                .ToListAsync();
            response.Result = _mapper.Map<List<BookReviewDto>>(reviews);
            response.IsSuccess = true;
            response.StatusCode = HttpStatusCode.OK;
            return response;
        }

        // Everyone's reviews are visible (#187), so any logged-in reader may list them. 404 only
        // when there's no such user (or the account is deleted); no reviews is an empty list.
        public async Task<APIResponse<List<UserReviewDto>>> GetUserReviewsAsync(string userName, string viewerId, int? take)
        {
            var response = new APIResponse<List<UserReviewDto>>
            {
                IsSuccess = false,
                StatusCode = HttpStatusCode.BadRequest
            };
            var normalized = (userName ?? "").Trim().ToUpperInvariant();
            var userId = await _userRepo.FindByCondition<User>(u => u.NormalizedUserName == normalized && u.DeletedAt == null)
                .Select(u => u.Id)
                .FirstOrDefaultAsync();
            if (userId == null)
            {
                response.ErrorMessages.Add("User not found.");
                response.StatusCode = HttpStatusCode.NotFound;
                return response;
            }

            // The copies the viewer can see, by the Library's own rule (#83)
            var visibleBooks = _dbContext.Books.Where(BookVisibility.VisibleTo(viewerId, _dbContext.Friendships));
            var query = _dbContext.ReviewItems
                .Where(r => r.UserId == userId)
                .OrderByDescending(r => r.CreatedAt).ThenByDescending(r => r.Id)
                .Select(r => new
                {
                    Review = r,
                    r.Work.Title,
                    r.Work.Author,
                    Book = visibleBooks.Where(b => b.BookId == r.BookId)
                        .Select(b => new { b.BookId, b.CoverImagePath })
                        .FirstOrDefault(),
                });
            if (take is > 0)
                query = query.Take(take.Value);
            var rows = await query.ToListAsync();

            response.Result = rows.Select(row => new UserReviewDto
            {
                Id = row.Review.Id,
                WorkId = row.Review.WorkId,
                Title = row.Title,
                Author = row.Author,
                BookId = row.Book?.BookId,
                CoverImagePath = row.Book?.CoverImagePath,
                ReviewHeader = row.Review.ReviewHeader,
                ReviewText = row.Review.ReviewText,
                Rating = row.Review.Rating,
                CreatedAt = row.Review.CreatedAt,
            }).ToList();
            response.IsSuccess = true;
            response.StatusCode = HttpStatusCode.OK;
            return response;
        }

        // #50, the user details page: newest first, and no reviews is an empty list,
        // so 404 only means the user doesn't exist
        public async Task<APIResponse<List<ReviewItemDto>>> GetUserReviewsAsAdminAsync(string userId)
        {
            var response = new APIResponse<List<ReviewItemDto>>
            {
                IsSuccess = false,
                StatusCode = HttpStatusCode.BadRequest
            };
            var user = await _userRepo.GetByIdAsync<User>(userId);
            if (user == null)
            {
                response.ErrorMessages.Add("User not found.");
                response.StatusCode = HttpStatusCode.NotFound;
                return response;
            }
            // Read straight from the reviews: the user as loaded above doesn't include them,
            // so this list always looked empty (#117)
            var reviews = await _dbContext.ReviewItems
                .Include(r => r.Book)
                .Where(r => r.UserId == userId)
                .OrderByDescending(r => r.CreatedAt)
                .ToListAsync();

            var reviewDtos = _mapper.Map<List<ReviewItemDto>>(reviews);
            response.IsSuccess = true;
            response.StatusCode = HttpStatusCode.OK;
            response.Result = reviewDtos;
            return response;
        }
        // Anyone who can see a copy may review the work, more than once (a reread, #187)
        public async Task<APIResponse<BookReviewDto>> CreateReviewAsync(string userId, int bookId, ReviewRequestDto request)
        {
            var response = new APIResponse<BookReviewDto>
            {
                IsSuccess = false,
                StatusCode = HttpStatusCode.BadRequest
            };
            var user = await _userRepo.GetByIdAsync<User>(userId);
            // A book you can't see looks missing (#83)
            var book = await _bookRepo.GetVisibleByIdAsync(bookId, userId);
            // Without these checks an unknown book crashed with a 500 (#117)
            if (user == null || book == null)
            {
                response.ErrorMessages.Add(book == null ? "Book not found." : "User not found.");
                response.StatusCode = HttpStatusCode.NotFound;
                return response;
            }
            var review = new ReviewItem
            {
                UserId = user.Id,
                User = user,
                BookId = book.BookId,
                WorkId = book.WorkId,
                // The server's date: the latest rating counts, so the caller can't choose it
                CreatedAt = DateTime.UtcNow,
            };
            Apply(request, review);
            _dbContext.ReviewItems.Add(review);
            await _dbContext.SaveChangesAsync();

            response.IsSuccess = true;
            response.StatusCode = HttpStatusCode.Created;
            response.Result = _mapper.Map<BookReviewDto>(review);
            return response;
        }

        // Only the author; the stars are required here too, so an old review without them gets some
        public async Task<APIResponse<BookReviewDto>> EditReviewAsync(string userId, int reviewId, ReviewRequestDto request)
        {
            var response = new APIResponse<BookReviewDto>
            {
                IsSuccess = false,
                StatusCode = HttpStatusCode.BadRequest
            };
            var review = await _dbContext.ReviewItems
                .Include(r => r.User)
                .FirstOrDefaultAsync(r => r.Id == reviewId);

            if (review == null)
            {
                response.ErrorMessages.Add("Review item not found.");
                response.StatusCode = HttpStatusCode.NotFound;
            }
            else if (review.UserId != userId)
            {
                SetNoReviewPermission(response);
            }
            else
            {
                Apply(request, review);
                await _dbContext.SaveChangesAsync();
                response.IsSuccess = true;
                response.StatusCode = HttpStatusCode.OK;
                response.Result = _mapper.Map<BookReviewDto>(review);
            }
            return response;
        }

        // The heading and text are optional: blank is none
        private static void Apply(ReviewRequestDto request, ReviewItem review)
        {
            review.Rating = request.Rating;
            review.ReviewHeader = string.IsNullOrWhiteSpace(request.ReviewHeader) ? null : request.ReviewHeader.Trim();
            review.ReviewText = string.IsNullOrWhiteSpace(request.ReviewText) ? null : request.ReviewText.Trim();
        }

        public Task<APIResponse<ReviewItemDto>> RemoveReviewItemAsync(string userId, int reviewId) =>
            RemoveReviewAsync(userId, reviewId, moderatorReason: null);

        public async Task<APIResponse<ReviewItemDto>> RemoveReviewAsAdminAsync(int reviewId, string? reason)
        {
            var why = reason?.Trim();
            return string.IsNullOrEmpty(why)
                ? ReasonMissing<ReviewItemDto>()
                : await RemoveReviewAsync(userId: null, reviewId, why);
        }

        private async Task<APIResponse<ReviewItemDto>> RemoveReviewAsync(string? userId, int reviewId, string? moderatorReason)
        {
            var isModerator = moderatorReason != null;
            var response = new APIResponse<ReviewItemDto>
            {
                IsSuccess = false,
                StatusCode = HttpStatusCode.BadRequest
            };
            var reviewToDelete = await _dbContext.ReviewItems
                .Include(r => r.User)
                .Include(r => r.Book)
                .FirstOrDefaultAsync(r => r.Id == reviewId);
            if (reviewToDelete != null && reviewToDelete.UserId != userId && !isModerator)
            {
                SetNoReviewPermission(response);
            }
            else if (reviewToDelete != null)
            {
                // Remove from User's Reviews
                if (reviewToDelete.User != null)
                    reviewToDelete.User.Reviews.Remove(reviewToDelete);

                // Remove from Book's Reviews
                if (reviewToDelete.Book != null)
                {
                    reviewToDelete.Book?.Reviews.Remove(reviewToDelete);
                    if (moderatorReason != null)
                        _notifications.NotifyReviewRemovedByAdmin(reviewToDelete.UserId, reviewToDelete.Book, onlyTheRating: false, moderatorReason);
                }

                // Remove from DbContext
                _dbContext.ReviewItems.Remove(reviewToDelete);

                await _dbContext.SaveChangesAsync();

                response.IsSuccess = true;
                response.StatusCode = HttpStatusCode.OK;
                response.Result = _mapper.Map<ReviewItemDto>(reviewToDelete);
            }
            else
            {
                response.ErrorMessages.Add("Review item not found.");
                response.StatusCode = HttpStatusCode.NotFound;
            }
            return response;
        }
        private static APIResponse<T> ReasonMissing<T>()
        {
            var response = new APIResponse<T> { IsSuccess = false, StatusCode = HttpStatusCode.BadRequest };
            response.ErrorMessages.Add("Give a reason: the author is told why.");
            return response;
        }

        private static void SetNoReviewPermission<T>(APIResponse<T> response)
        {
            response.ErrorMessages.Add("You do not have permission to change this review.");
            response.StatusCode = HttpStatusCode.Forbidden;
        }
    }
}
