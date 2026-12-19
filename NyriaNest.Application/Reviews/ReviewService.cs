using AutoMapper;
using Microsoft.EntityFrameworkCore;
using NyriaNest.Application.Common;
using NyriaNest.Application.DTOs.Reviews;
using NyriaNest.Application.Interfaces;
using NyriaNest.Application.Notifications;
using NyriaNest.Domain.Entities;
using NyriaNest.Domain.Enums;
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
        // #194: Discover > Reviews. Other people's reviews of works the viewer can get, filtered,
        // sorted and paged in the database.
        Task<APIResponse<ReviewFeedDto>> GetFeedAsync(string viewerId, ReviewFeedQuery query);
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
            // #190: which of them I've reported, for the card's "Reported"
            if (userId != null)
            {
                var ids = reviews.Select(r => r.Id).ToList();
                var reported = await _dbContext.ReviewReports
                    .Where(x => x.ReporterId == userId && ids.Contains(x.ReviewId))
                    .Select(x => x.ReviewId)
                    .ToListAsync();
                foreach (var dto in response.Result)
                    dto.ReportedByMe = reported.Contains(dto.Id);
            }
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

            // The copies the viewer can see, by the Library's own rule (#83), own copies included
            var visibleBooks = _dbContext.Books.Where(BookVisibility.VisibleTo(viewerId, _dbContext.Friendships));
            var query = _dbContext.ReviewItems
                .Where(r => r.UserId == userId)
                .OrderByDescending(r => r.CreatedAt).ThenByDescending(r => r.Id)
                .Select(r => new
                {
                    Review = r,
                    r.Work.Title,
                    r.Work.Author,
                    // #193: the review opens any copy of the work the viewer can see. The reviewed
                    // copy first, then by the order in GetFeedAsync, with the viewer's own first.
                    // Two lookups for the same reason as there.
                    ReviewedCopy = visibleBooks.Where(b => b.BookId == r.BookId)
                        .Select(b => new { b.BookId, b.CoverImagePath })
                        .FirstOrDefault(),
                    OtherCopy = visibleBooks.Where(b => b.WorkId == r.WorkId)
                        .OrderBy(b => b.OwnerId == viewerId ? 0 : b.OwnerId == null ? 1 : 2)
                        .ThenBy(b => b.BookId)
                        .Select(b => new { b.BookId, b.CoverImagePath })
                        .FirstOrDefault(),
                    // The cover shows even without a copy to open: the reviewed copy's, else any
                    // copy's, seen or not. Only the picture is sent, never a copy's id.
                    ReviewedCover = _dbContext.Books.Where(b => b.BookId == r.BookId)
                        .Select(b => b.CoverImagePath)
                        .FirstOrDefault(),
                    AnyCover = _dbContext.Books.Where(b => b.WorkId == r.WorkId && b.CoverImagePath != null)
                        .OrderBy(b => b.BookId)
                        .Select(b => b.CoverImagePath)
                        .FirstOrDefault(),
                    // #190: the viewer reported it
                    ReportedByMe = _dbContext.ReviewReports.Any(x => x.ReviewId == r.Id && x.ReporterId == viewerId),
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
                BookId = (row.ReviewedCopy ?? row.OtherCopy)?.BookId,
                CoverImagePath = row.ReviewedCover ?? row.OtherCopy?.CoverImagePath ?? row.AnyCover,
                ReviewHeader = row.Review.ReviewHeader,
                ReviewText = row.Review.ReviewText,
                Rating = row.Review.Rating,
                CreatedAt = row.Review.CreatedAt,
                ReportedByMe = row.ReportedByMe,
            }).ToList();
            response.IsSuccess = true;
            response.StatusCode = HttpStatusCode.OK;
            return response;
        }

        // #194, Discover > Reviews: other people's reviews of works with a copy I can get, each on
        // its own. Everything is worked out in the database, and the page is one query plus a count.
        public async Task<APIResponse<ReviewFeedDto>> GetFeedAsync(string viewerId, ReviewFeedQuery q)
        {
            var response = new APIResponse<ReviewFeedDto>
            {
                IsSuccess = false,
                StatusCode = HttpStatusCode.BadRequest
            };
            if (q.Rating is < 1 or > 5)
            {
                response.ErrorMessages.Add("A rating filter is 1 to 5 stars.");
                return response;
            }

            // The copies I can get: ones I can see (the Library's rule, #83) that aren't mine. This
            // one set decides which works show, which genres count, and which copy a card opens.
            var toGet = _dbContext.Books
                .Where(BookVisibility.VisibleTo(viewerId, _dbContext.Friendships))
                .Where(b => b.OwnerId != viewerId);

            var reviews = _dbContext.ReviewItems.AsNoTracking()
                .Where(r => r.UserId != viewerId)
                .Where(r => toGet.Any(b => b.WorkId == r.WorkId));

            // "Words" are a heading or text, as on My reviews. One with neither words nor stars
            // never shows; one with stars only shows when asked for.
            reviews = q.IncludeRatingsOnly
                ? reviews.Where(r => r.Rating != null
                    || (r.ReviewHeader != null && r.ReviewHeader.Trim() != "")
                    || (r.ReviewText != null && r.ReviewText.Trim() != ""))
                : reviews.Where(r => (r.ReviewHeader != null && r.ReviewHeader.Trim() != "")
                    || (r.ReviewText != null && r.ReviewText.Trim() != ""));

            // Reading state is per copy, reviews per work: having read any copy counts
            if (!q.IncludeRead)
            {
                var readWorks = _dbContext.ReadingProgress
                    .Where(p => p.UserId == viewerId && p.State == ReadingState.Read)
                    .Select(p => p.Book.WorkId);
                reviews = reviews.Where(r => !readWorks.Contains(r.WorkId));
            }

            if (q.From == ReviewFeedFrom.Friends)
            {
                var friendIds = _dbContext.Friendships
                    .Where(f => f.Status == FriendshipStatus.Accepted && (f.RequesterId == viewerId || f.AddresseeId == viewerId))
                    .Select(f => f.RequesterId == viewerId ? f.AddresseeId : f.RequesterId);
                reviews = reviews.Where(r => friendIds.Contains(r.UserId));
            }

            if (q.Genre is GenreEnums genre)
                reviews = reviews.Where(r => toGet.Any(b => b.WorkId == r.WorkId && b.Genres.Any(g => g.Genre == genre)));

            // Half stars in the database: 4 stars or more is 8 or more; 5 stars is 5 only
            if (q.Rating is int stars)
                reviews = stars == 5
                    ? reviews.Where(r => r.Rating == 10)
                    : reviews.Where(r => r.Rating >= stars * 2);

            if (!string.IsNullOrWhiteSpace(q.Q))
            {
                var term = q.Q.Trim().ToLower();
                reviews = reviews.Where(r => r.Work.Title.ToLower().Contains(term)
                    || r.Work.Author.ToLower().Contains(term)
                    || (r.ReviewHeader != null && r.ReviewHeader.ToLower().Contains(term))
                    || (r.ReviewText != null && r.ReviewText.ToLower().Contains(term)));
            }

            // Each sort ends with the review id, so reviews that tie keep one order from page to
            // page. No rating goes last in Top rated on every database, not by its null order.
            // Most reviewed counts each reader once, so rereads don't push a work up.
            reviews = q.Sort switch
            {
                ReviewFeedSort.Newest => reviews.OrderByDescending(r => r.CreatedAt).ThenByDescending(r => r.Id),
                ReviewFeedSort.Reviews => reviews
                    .OrderByDescending(r => _dbContext.ReviewItems.Where(o => o.WorkId == r.WorkId).Select(o => o.UserId).Distinct().Count())
                    .ThenByDescending(r => r.CreatedAt).ThenByDescending(r => r.Id),
                _ => reviews
                    .OrderBy(r => r.Rating == null ? 1 : 0)
                    .ThenByDescending(r => r.Rating)
                    .ThenByDescending(r => r.CreatedAt).ThenByDescending(r => r.Id),
            };

            var total = await reviews.CountAsync();
            var pageSize = Math.Clamp(q.PageSize, 1, 50);
            var page = Math.Max(1, q.Page);

            var rows = await reviews
                .Skip((page - 1) * pageSize)
                .Take(pageSize)
                .Select(r => new
                {
                    Review = r,
                    r.Work.Title,
                    r.Work.Author,
                    r.User.UserName,
                    r.User.ProfilePictureUrl,
                    // The copy the review was written on when I can get it, otherwise another
                    // one (#193): my own (only in a user's reviews, as toGet leaves mine out),
                    // then the library's e-book, then a friend's, the lowest id first. Two
                    // lookups, as one ordered by the review's copy needs SQL APPLY, which SQLite
                    // (the tests' database) doesn't have.
                    ReviewedCopy = toGet.Where(b => b.BookId == r.BookId)
                        .Select(b => new { b.BookId, b.CoverImagePath })
                        .FirstOrDefault(),
                    OtherCopy = toGet.Where(b => b.WorkId == r.WorkId)
                        .OrderBy(b => b.OwnerId == viewerId ? 0 : b.OwnerId == null ? 1 : 2)
                        .ThenBy(b => b.BookId)
                        .Select(b => new { b.BookId, b.CoverImagePath })
                        .FirstOrDefault(),
                    // #190: the viewer reported it
                    ReportedByMe = _dbContext.ReviewReports.Any(x => x.ReviewId == r.Id && x.ReporterId == viewerId),
                })
                .ToListAsync();

            response.Result = new ReviewFeedDto
            {
                Items = rows.Select(row => new FeedReviewDto
                {
                    Id = row.Review.Id,
                    WorkId = row.Review.WorkId,
                    Title = row.Title,
                    Author = row.Author,
                    BookId = (row.ReviewedCopy ?? row.OtherCopy)?.BookId,
                    CoverImagePath = (row.ReviewedCopy ?? row.OtherCopy)?.CoverImagePath,
                    ReviewHeader = row.Review.ReviewHeader,
                    ReviewText = row.Review.ReviewText,
                    Rating = row.Review.Rating,
                    CreatedAt = row.Review.CreatedAt,
                    UserId = row.Review.UserId,
                    UserName = row.UserName!,
                    ProfilePictureUrl = row.ProfilePictureUrl,
                    ReportedByMe = row.ReportedByMe,
                }).ToList(),
                TotalCount = total,
                Page = page,
                PageSize = pageSize,
                AnyBooksToGet = await toGet.AnyAsync(),
            };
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
            // The friends' notifications keep the review's id (#189), so they're saved after the
            // review, in one transaction: both happen or neither does
            await using var transaction = await _dbContext.BeginTransactionAsync();
            _dbContext.ReviewItems.Add(review);
            await _dbContext.SaveChangesAsync();
            await _notifications.NotifyFriendReviewedAsync(review, user.UserName!);
            await _dbContext.SaveChangesAsync();
            await transaction.CommitAsync();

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
                .Include(r => r.Work)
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
                reviewToDelete.Book?.Reviews.Remove(reviewToDelete);

                // The author is told also when the copy is gone (#190); the review's reports go with it (cascade)
                if (moderatorReason != null)
                    _notifications.NotifyReviewRemovedByAdmin(reviewToDelete, moderatorReason);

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
