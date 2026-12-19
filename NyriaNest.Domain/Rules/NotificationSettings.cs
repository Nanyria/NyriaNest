using NyriaNest.Domain.Enums;

namespace NyriaNest.Domain.Rules
{
    /// <summary>
    /// The notification types the user can turn off in Settings (#189), in the order Settings shows
    /// them. The rest are about the user's own books, loans and requests, so they always come.
    /// </summary>
    public static class NotificationSettings
    {
        public static readonly IReadOnlyList<NotificationType> CanBeTurnedOff = [NotificationType.FriendReviewed];
    }
}
