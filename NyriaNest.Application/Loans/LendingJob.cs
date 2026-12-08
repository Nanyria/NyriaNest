using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using NyriaNest.Application.Interfaces;
using NyriaNest.Application.Notifications;
using NyriaNest.Domain.Enums;

namespace NyriaNest.Application.Loans
{
    /// <summary>
    /// The daily lending job (#85), one of the IDailyJobs DailyJobsService in the API runs once a day;
    /// tests run it directly with a fake clock. It stays here, not under Notifications, because expiry
    /// is a lending rule and the reminders are decided by lending data. Each run:
    /// - reminds the owner about a request they haven't answered, RequestReminderDays after the book
    ///   became free for it (AvailableAt), and again every as many days;
    /// - expires a request the owner hasn't answered after RequestExpiryMonths and tells the friend,
    ///   who can ask again. Nothing is handed on: the whole queue was asked for when the book came back;
    /// - reminds the owner every RequestReminderDays about a return a friend reported and they haven't confirmed;
    /// - #133: reminds a friend DueSoonReminderDays before their loan is due, and tells the owner the day
    ///   after a loan's due date (to a friend or a name); each once per due date.
    /// What was sent is remembered on the rows, so running twice on the same day sends nothing twice.
    /// </summary>
    public class LendingJob : IDailyJob
    {
        private readonly IAppDbContext _db;
        private readonly INotificationService _notifications;
        private readonly LendingOptions _options;
        private readonly TimeProvider _clock;
        private readonly ILogger<LendingJob> _logger;

        public LendingJob(IAppDbContext db, INotificationService notifications, IOptions<LendingOptions> options,
            TimeProvider clock, ILogger<LendingJob> logger)
        {
            _db = db;
            _notifications = notifications;
            _options = options.Value;
            _clock = clock;
            _logger = logger;
        }

        // The daily runner only needs it done; the counts are logged here
        async Task IDailyJob.RunAsync(CancellationToken ct) => await RunAsync(ct);

        /// <summary>One run; returns what it did (the tests check the counts).</summary>
        public async Task<LendingJobResult> RunAsync(CancellationToken ct = default)
        {
            var now = _clock.GetUtcNow().UtcDateTime;
            var every = TimeSpan.FromDays(_options.RequestReminderDays);

            // ---- Open requests: expire, or remind the owner ----
            var open = await _db.BorrowRequests
                .Include(r => r.Borrower)
                .Include(r => r.Book).ThenInclude(b => b.Owner)
                .Where(r => r.Status == BorrowRequestStatus.Requested)
                .ToListAsync(ct);

            int expired = 0, requestReminders = 0;
            foreach (var request in open)
            {
                if (now >= request.AvailableAt.AddMonths(_options.RequestExpiryMonths))
                {
                    // Only the friend is told; an expiring request isn't also a reminder
                    request.Status = BorrowRequestStatus.Expired;
                    request.AnsweredAt = now;
                    _notifications.NotifyRequestExpired(request.BorrowerId, request.Book, request.Book.Owner?.UserName ?? "");
                    expired++;
                }
                else if (IsDue(request.AvailableAt, request.LastReminderAt, now, every))
                {
                    _notifications.NotifyRequestReminder(request.Book, request.BorrowerId, request.Borrower.UserName ?? "");
                    request.LastReminderAt = now;
                    requestReminders++;
                }
            }

            // ---- Reported returns the owner hasn't confirmed ----
            var reported = await _db.CheckOutItems
                .Include(l => l.User)
                .Include(l => l.Book)
                .Where(l => l.ReportedReturnedDate != null)
                .ToListAsync(ct);

            int returnReminders = 0;
            foreach (var loan in reported)
            {
                if (!IsDue(loan.ReportedReturnedDate!.Value, loan.ReturnReminderSentAt, now, every))
                    continue;
                _notifications.NotifyReturnReminder(loan.Book, loan.UserId, loan.User?.UserName ?? "");
                loan.ReturnReminderSentAt = now;
                returnReminders++;
            }

            // ---- #133: due soon (the friend) and overdue (the owner), once per due date ----
            // A reported return is left out: the owner is reminded to confirm it instead (above).
            // Days are compared in UTC; due today isn't overdue.
            var today = DateOnly.FromDateTime(now);
            var current = await _db.CheckOutItems
                .Include(l => l.User)
                .Include(l => l.Book).ThenInclude(b => b.Owner)
                .Where(l => l.ReportedReturnedDate == null && l.Book.OwnerId != null
                    && (l.OverdueNoticeSentAt == null || (l.UserId != null && l.DueSoonReminderSentAt == null)))
                .ToListAsync(ct);

            int dueSoon = 0, overdue = 0;
            foreach (var loan in current)
            {
                var due = DateOnly.FromDateTime(loan.ReturnDate);
                if (today > due)
                {
                    if (loan.OverdueNoticeSentAt != null)
                        continue;
                    _notifications.NotifyLoanOverdue(loan.Book, loan.UserId, loan.BorrowerName ?? loan.User?.UserName ?? "", due);
                    loan.OverdueNoticeSentAt = now;
                    overdue++;
                }
                else if (loan.UserId != null && loan.DueSoonReminderSentAt == null
                    && today >= due.AddDays(-_options.DueSoonReminderDays))
                {
                    _notifications.NotifyLoanDueSoon(loan.UserId, loan.Book, loan.Book.Owner?.UserName ?? "", due);
                    loan.DueSoonReminderSentAt = now;
                    dueSoon++;
                }
            }

            await _db.SaveChangesAsync(ct);
            var result = new LendingJobResult(requestReminders, expired, returnReminders, dueSoon, overdue);
            _logger.LogInformation("Lending job: {RequestReminders} request reminders, {Expired} expired, {ReturnReminders} return reminders, " +
                "{DueSoon} due soon, {Overdue} overdue.",
                result.RequestReminders, result.Expired, result.ReturnReminders, result.DueSoonReminders, result.OverdueNotices);
            return result;
        }

        // The first reminder is due "every" after the start; each next one "every" after the last
        private static bool IsDue(DateTime start, DateTime? lastSent, DateTime now, TimeSpan every) =>
            now >= (lastSent ?? start) + every;
    }

    /// <summary>What one run of the daily job did, for the log.</summary>
    public record LendingJobResult(int RequestReminders, int Expired, int ReturnReminders, int DueSoonReminders, int OverdueNotices);
}
