using NyriaNest.Domain.Entities;
using System.Text.RegularExpressions;

namespace NyriaNest.Domain.Rules
{
    /// <summary>
    /// A deleted account is anonymised, not removed, so other people's history and books'
    /// ratings still make sense (#78, #90). Wherever its name was shown, it shows "Deleted user".
    /// </summary>
    public static class DeletedUsers
    {
        public const string DisplayName = "Deleted user";

        /// <summary>The name to show for <paramref name="user"/>: "Deleted user" once it's deleted.</summary>
        public static string NameOf(User? user) =>
            user == null ? "" : user.DeletedAt == null ? user.UserName ?? "" : DisplayName;

        /// <summary>
        /// <paramref name="text"/> with every whole <paramref name="userName"/> in it replaced by "Deleted user",
        /// for texts stored with the name in them (notifications, history notes). Case-sensitive, and only
        /// where no other user-name character joins on, so "anna" leaves "annabel" and "anna.b" alone;
        /// a full stop that ends the sentence doesn't count.
        /// </summary>
        public static string ReplaceName(string text, string userName) =>
            Regex.Replace(text, $@"(?<![\w.@+-]){Regex.Escape(userName)}(?![\w@+-]|\.\w)", DisplayName);
    }
}
