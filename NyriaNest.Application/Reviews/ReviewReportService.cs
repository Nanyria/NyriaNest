using Microsoft.EntityFrameworkCore;
using NyriaNest.Application.Common;
using NyriaNest.Application.DTOs.Reviews;
using NyriaNest.Application.Interfaces;
using NyriaNest.Domain.Entities;
using NyriaNest.Domain.Enums;
using NyriaNest.Domain.Rules;
using System.Net;

namespace NyriaNest.Application.Reviews
{
    public interface IReviewReportService
    {
        // A reader reports someone else's review, once. isAdmin: admins don't report, they remove.
        Task<APIResponse<object>> ReportAsync(string reporterId, bool isAdmin, int reviewId, ReportReviewRequestDto request);
        // The reviews with open reports: most reported first, then the oldest report first
        Task<APIResponse<List<ReportedReviewDto>>> GetReportedAsync();
        // Keep the review: closes its open reports. Nobody is told; others can report it again.
        Task<APIResponse<object>> KeepAsync(string adminId, int reviewId);
    }

    /// <summary>
    /// Reported reviews (#190): readers report reviews, admins keep or delete them. Deleting goes
    /// through the existing admin delete in ReviewService, which tells the writer; the reports go
    /// with the review (cascade). A report hides nothing.
    /// </summary>
    public class ReviewReportService : IReviewReportService
    {
        private readonly IAppDbContext _dbContext;

        public ReviewReportService(IAppDbContext dbContext)
        {
            _dbContext = dbContext;
        }

        public async Task<APIResponse<object>> ReportAsync(string reporterId, bool isAdmin, int reviewId, ReportReviewRequestDto request)
        {
            if (isAdmin)
                return Failed(HttpStatusCode.Forbidden, "Admins don't report reviews: remove it instead.");

            var review = await _dbContext.ReviewItems
                .Where(r => r.Id == reviewId)
                .Select(r => new { r.UserId })
                .FirstOrDefaultAsync();
            if (review == null)
                return Failed(HttpStatusCode.NotFound, "Review not found.");
            if (review.UserId == reporterId)
                return Failed(HttpStatusCode.BadRequest, "You can't report your own review.");

            if (!Enum.IsDefined(request.Reason))
                return Failed(HttpStatusCode.BadRequest, "Pick a reason.");
            var details = string.IsNullOrWhiteSpace(request.Details) ? null : request.Details.Trim();
            if (request.Reason == ReviewReportReason.Other && details == null)
                return Failed(HttpStatusCode.BadRequest, "Tell us what's wrong with it.");
            if (details?.Length > ReviewReport.DetailsMaxLength)
                return Failed(HttpStatusCode.BadRequest, $"At most {ReviewReport.DetailsMaxLength} characters.");

            // Once per reader, kept or not: a report can't be taken back or made again
            if (await _dbContext.ReviewReports.AnyAsync(x => x.ReviewId == reviewId && x.ReporterId == reporterId))
                return Failed(HttpStatusCode.BadRequest, "You've reported this review already.");

            _dbContext.ReviewReports.Add(new ReviewReport
            {
                ReviewId = reviewId,
                ReporterId = reporterId,
                Reason = request.Reason,
                Details = details,
            });
            await _dbContext.SaveChangesAsync();
            return Ok();
        }

        public async Task<APIResponse<List<ReportedReviewDto>>> GetReportedAsync()
        {
            var open = await _dbContext.ReviewReports
                .Where(x => x.KeptAt == null)
                .Select(x => new
                {
                    x.Id,
                    x.ReviewId,
                    x.Reason,
                    x.Details,
                    x.ReporterId,
                    Reporter = x.Reporter,
                    x.CreatedAt,
                })
                .ToListAsync();
            var reviewIds = open.Select(x => x.ReviewId).Distinct().ToList();

            // Admins see every copy, so the reviewed copy is the one to open; when it's gone, any copy
            var reviews = await _dbContext.ReviewItems
                .Where(r => reviewIds.Contains(r.Id))
                .Select(r => new
                {
                    Review = r,
                    r.Work.Title,
                    r.Work.Author,
                    r.User,
                    Copy = _dbContext.Books.Where(b => b.BookId == r.BookId)
                        .Select(b => new { b.BookId, b.CoverImagePath })
                        .FirstOrDefault()
                        ?? _dbContext.Books.Where(b => b.WorkId == r.WorkId)
                            .OrderBy(b => b.BookId)
                            .Select(b => new { b.BookId, b.CoverImagePath })
                            .FirstOrDefault(),
                })
                .ToListAsync();

            var rows = reviews.Select(row =>
            {
                var reports = open.Where(x => x.ReviewId == row.Review.Id)
                    .OrderBy(x => x.CreatedAt).ThenBy(x => x.Id)
                    .Select(x => new ReviewReportDto
                    {
                        Id = x.Id,
                        Reason = x.Reason,
                        Details = x.Details,
                        ReporterId = x.ReporterId,
                        ReporterUserName = DeletedUsers.NameOf(x.Reporter),
                        CreatedAt = x.CreatedAt,
                    })
                    .ToList();
                return new ReportedReviewDto
                {
                    Review = new FeedReviewDto
                    {
                        Id = row.Review.Id,
                        WorkId = row.Review.WorkId,
                        Title = row.Title,
                        Author = row.Author,
                        BookId = row.Copy?.BookId,
                        CoverImagePath = row.Copy?.CoverImagePath,
                        ReviewHeader = row.Review.ReviewHeader,
                        ReviewText = row.Review.ReviewText,
                        Rating = row.Review.Rating,
                        CreatedAt = row.Review.CreatedAt,
                        UserId = row.Review.UserId,
                        UserName = DeletedUsers.NameOf(row.User),
                        ProfilePictureUrl = row.User.DeletedAt == null ? row.User.ProfilePictureUrl : null,
                    },
                    ReportCount = reports.Count,
                    Reports = reports,
                };
            })
            .OrderByDescending(r => r.ReportCount)
            .ThenBy(r => r.Reports[0].CreatedAt)
            .ThenBy(r => r.Reports[0].Id)
            .ToList();

            return new APIResponse<List<ReportedReviewDto>>
            {
                IsSuccess = true,
                StatusCode = HttpStatusCode.OK,
                Result = rows,
            };
        }

        public async Task<APIResponse<object>> KeepAsync(string adminId, int reviewId)
        {
            if (!await _dbContext.ReviewItems.AnyAsync(r => r.Id == reviewId))
                return Failed(HttpStatusCode.NotFound, "Review not found.");

            var open = await _dbContext.ReviewReports
                .Where(x => x.ReviewId == reviewId && x.KeptAt == null)
                .ToListAsync();
            var now = DateTime.UtcNow;
            foreach (var report in open)
            {
                report.KeptAt = now;
                report.KeptById = adminId;
            }
            await _dbContext.SaveChangesAsync();
            return Ok();
        }

        private static APIResponse<object> Ok() =>
            new() { IsSuccess = true, StatusCode = HttpStatusCode.OK };

        private static APIResponse<object> Failed(HttpStatusCode status, string message)
        {
            var response = new APIResponse<object> { IsSuccess = false, StatusCode = status };
            response.ErrorMessages.Add(message);
            return response;
        }
    }
}
