using NyriaNest.Domain.Entities;
using System.Linq.Expressions;

namespace NyriaNest.Application.Interfaces
{
    /// <summary>
    /// User data: lookups with the user's books and lists, changes, saving. Creating and
    /// deleting users, passwords and roles go through IIdentityService.
    /// </summary>
    public interface IUserRepo
    {
        Task UpdateAsync<T>(T entity) where T : User;
        Task<IEnumerable<T>> GetAllAsync<T>() where T : User;
        Task<T?> GetByIdAsync<T>(string id) where T : User;
        Task<T?> GetByEmailAsync<T>(string email) where T : User;
        Task<T?> GetByUserNameAsync<T>(string userName) where T : User;

        Task SaveAsync();
        IQueryable<T> FindByCondition<T>(Expression<Func<T, bool>> expression) where T : User;
    }
}
