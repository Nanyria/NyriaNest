using NyriaNest.Domain.Enums;

namespace NyriaNest.Domain.Rules
{
    /// <summary>
    /// The notification types the user can turn on and off in Settings (#189), in the order Settings
    /// shows them. The rest are about the user's own books, loans and requests, so they always come.
    /// </summary>
    public static class NotificationSettings
    {
        public static readonly IReadOnlyList<NotificationType> CanBeTurnedOff =
        [
            NotificationType.FriendReviewed,
            NotificationType.FriendAddedBook,
            NotificationType.SharingEnded,
        ];

        /// <summary>
        /// Whether a type comes when the user hasn't chosen. A friend adding a book could be many
        /// notifications at once, so the user turns that on; the rest are on.
        /// </summary>
        public static bool IsOnByDefault(NotificationType type) => type != NotificationType.FriendAddedBook;
    }
}
