namespace NyriaNest.Domain.Enums
{
    /// <summary>
    /// Why a reader reported a review (#190). Saved as a number: never change or reuse a number.
    /// 0 is no reason, so a report without one is refused.
    /// </summary>
    public enum ReviewReportReason
    {
        Spam = 1,
        RudeOrHurtful = 2,
        OffTopic = 3,
        Spoilers = 4,
        Other = 5,
    }
}
