namespace NyriaNest.Api.Tests.TestSupport;

/// <summary>
/// Dates as the API handles them: days in UTC, a due date stored as that day's midnight (UTC).
/// Use with <c>using static NyriaNest.Api.Tests.TestSupport.TestDates;</c>.
/// </summary>
public static class TestDates
{
    public static DateOnly Today => DateOnly.FromDateTime(DateTime.UtcNow);

    /// <summary>The start of <paramref name="day"/> in UTC, the way a due date is stored.</summary>
    public static DateTime Midnight(DateOnly day) => day.ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc);
}
