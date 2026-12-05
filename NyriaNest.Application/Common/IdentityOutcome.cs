namespace NyriaNest.Application.Common
{
    /// <summary>
    /// How an account operation through IIdentityService went, without Application having to
    /// know Identity's own result type. The error texts are Identity's, unchanged.
    /// </summary>
    public sealed class IdentityOutcome
    {
        public bool Succeeded { get; init; }
        public IReadOnlyList<string> Errors { get; init; } = [];

        /// <summary>The password reset token was wrong, already used or expired.</summary>
        public bool InvalidToken { get; init; }

        public static IdentityOutcome Success { get; } = new() { Succeeded = true };
    }
}
