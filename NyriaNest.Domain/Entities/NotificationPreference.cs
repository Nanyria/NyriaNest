using NyriaNest.Domain.Enums;

namespace NyriaNest.Domain.Entities
{
    /// <summary>
    /// The user's choice in Settings for one notification type (#189): one row per user and type.
    /// No row means the default, which is on. Only the types NotificationSettings.CanBeTurnedOff lists are stored.
    /// </summary>
    public class NotificationPreference
    {
        public string UserId { get; set; } = null!;

        public User User { get; set; } = null!;

        public NotificationType Type { get; set; }

        public bool Enabled { get; set; }
    }
}
