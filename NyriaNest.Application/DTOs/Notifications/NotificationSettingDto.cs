using NyriaNest.Domain.Enums;

namespace NyriaNest.Application.DTOs.Notifications
{
    /// <summary>#189: a notification type the user can turn off in Settings, and whether it's on.</summary>
    public class NotificationSettingDto
    {
        public NotificationType Type { get; set; }
        public bool Enabled { get; set; }
    }

    /// <summary>#189: the body of PUT api/notifications/settings/{type}.</summary>
    public class NotificationSettingRequestDto
    {
        public bool Enabled { get; set; }
    }
}
