using Microsoft.AspNetCore.Identity;
using NyriaNest.Application.Common;
using NyriaNest.Application.Interfaces;
using NyriaNest.Domain.Entities;

namespace NyriaNest.Infrastructure.Identity
{
    /// <summary>
    /// IIdentityService on top of ASP.NET Identity's UserManager. Each method hands straight on
    /// to UserManager, so the rules (password policy, unique names, hashing) stay Identity's.
    /// Only AnonymiseAsync goes to the store, since a deleted account breaks those rules on purpose.
    /// </summary>
    public class IdentityService : IIdentityService
    {
        private readonly UserManager<User> _userManager;
        private readonly IUserStore<User> _userStore;

        public IdentityService(UserManager<User> userManager, IUserStore<User> userStore)
        {
            _userManager = userManager;
            _userStore = userStore;
        }

        public Task<User?> FindByIdAsync(string userId) => _userManager.FindByIdAsync(userId);
        public Task<User?> FindByEmailAsync(string email) => _userManager.FindByEmailAsync(email);
        public Task<User?> FindByUserNameAsync(string userName) => _userManager.FindByNameAsync(userName);

        public async Task<IdentityOutcome> CreateUserAsync(User user, string password) =>
            ToOutcome(await _userManager.CreateAsync(user, password));

        public async Task<IdentityOutcome> UpdateUserAsync(User user) =>
            ToOutcome(await _userManager.UpdateAsync(user));

        public async Task<IdentityOutcome> AnonymiseAsync(User user)
        {
            // Roles first, while the user still passes Identity's checks (an email is required)
            var roles = await _userManager.GetRolesAsync(user);
            if (roles.Count > 0)
            {
                var removed = await _userManager.RemoveFromRolesAsync(user, roles);
                if (!removed.Succeeded) return ToOutcome(removed);
            }

            // Unique, like every user name, and nobody can log in with it: there's no password
            user.UserName = $"deleted-{user.Id}";
            user.NormalizedUserName = _userManager.NormalizeName(user.UserName);
            user.Email = null;
            user.NormalizedEmail = null;
            user.EmailConfirmed = false;
            user.PhoneNumber = null;
            user.PhoneNumberConfirmed = false;
            user.PasswordHash = null;
            user.LockoutEnd = null;
            user.SecurityStamp = Guid.NewGuid().ToString(); // ends every session (#113)

            // Straight to the store: UserManager.UpdateAsync would refuse a user without an email
            return ToOutcome(await _userStore.UpdateAsync(user, CancellationToken.None));
        }

        public Task<IList<string>> GetRolesAsync(User user) => _userManager.GetRolesAsync(user);

        public async Task<IdentityOutcome> AddToRoleAsync(User user, string role) =>
            ToOutcome(await _userManager.AddToRoleAsync(user, role));

        public async Task<IdentityOutcome> SetRoleAsync(User user, string role)
        {
            var currentRoles = await _userManager.GetRolesAsync(user);
            if (currentRoles.Any())
            {
                var removed = await _userManager.RemoveFromRolesAsync(user, currentRoles);
                if (!removed.Succeeded)
                    return ToOutcome(removed);
            }
            return ToOutcome(await _userManager.AddToRoleAsync(user, role));
        }

        public Task<bool> CheckPasswordAsync(User user, string password) =>
            _userManager.CheckPasswordAsync(user, password);

        public async Task<IdentityOutcome> ChangePasswordAsync(User user, string currentPassword, string newPassword) =>
            ToOutcome(await _userManager.ChangePasswordAsync(user, currentPassword, newPassword));

        public Task<string> CreatePasswordResetTokenAsync(User user) =>
            _userManager.GeneratePasswordResetTokenAsync(user);

        public async Task<IdentityOutcome> ResetPasswordAsync(User user, string token, string newPassword) =>
            ToOutcome(await _userManager.ResetPasswordAsync(user, token, newPassword));

        public Task<string> GetSecurityStampAsync(User user) => _userManager.GetSecurityStampAsync(user);

        public Task RenewSecurityStampAsync(User user) => _userManager.UpdateSecurityStampAsync(user);

        private static IdentityOutcome ToOutcome(IdentityResult result) => result.Succeeded
            ? IdentityOutcome.Success
            : new IdentityOutcome
            {
                Errors = result.Errors.Select(e => e.Description).ToList(),
                InvalidToken = result.Errors.Any(e => e.Code == nameof(IdentityErrorDescriber.InvalidToken))
            };
    }
}
