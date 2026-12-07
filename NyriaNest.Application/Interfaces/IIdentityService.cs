using NyriaNest.Application.Common;
using NyriaNest.Domain.Entities;

namespace NyriaNest.Application.Interfaces
{
    /// <summary>
    /// Accounts: creating and deleting users, passwords, roles and the security stamp. The one
    /// place that talks to ASP.NET Identity; user data (books, loans, lists) goes through IUserRepo.
    /// </summary>
    public interface IIdentityService
    {
        // Identity's lookups, by its normalised user name and e-mail (login, password reset)
        Task<User?> FindByIdAsync(string userId);
        Task<User?> FindByEmailAsync(string email);
        Task<User?> FindByUserNameAsync(string userName);

        Task<IdentityOutcome> CreateUserAsync(User user, string password);
        // Checks the user name and e-mail are free, then saves
        Task<IdentityOutcome> UpdateUserAsync(User user);
        // A deleted account (#90): no login, email, phone or roles, a placeholder user name and a
        // new security stamp, so its tokens stop working. Saves, along with other pending changes.
        Task<IdentityOutcome> AnonymiseAsync(User user);

        Task<IList<string>> GetRolesAsync(User user);
        Task<IdentityOutcome> AddToRoleAsync(User user, string role);
        // Replaces whatever roles the user has with this one
        Task<IdentityOutcome> SetRoleAsync(User user, string role);

        Task<bool> CheckPasswordAsync(User user, string password);
        Task<IdentityOutcome> ChangePasswordAsync(User user, string currentPassword, string newPassword);
        Task<string> CreatePasswordResetTokenAsync(User user);
        Task<IdentityOutcome> ResetPasswordAsync(User user, string token, string newPassword);

        // The stamp changes with the password; a token carrying an old stamp is turned down
        Task<string> GetSecurityStampAsync(User user);
        Task RenewSecurityStampAsync(User user);
    }
}
