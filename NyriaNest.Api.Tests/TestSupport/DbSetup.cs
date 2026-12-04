using NyriaNest.Domain.Entities;
using NyriaNest.Domain.Enums;

namespace NyriaNest.Api.Tests.TestSupport;

/// <summary>
/// Puts data straight into the API's database before a request, e.g.
/// <c>var bookId = await factory.AddBookAsync(me.Id);</c>. Set only what a test cares about.
/// </summary>
public static class DbSetup
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    /// <summary>
    /// A book of <paramref name="ownerId"/>'s, or a shared library book when null. Without a
    /// <paramref name="type"/> it follows the app's rule (ADR 0004): the shared library has
    /// e-books, owners have paperbacks. <paramref name="takenDown"/> is Lost or Removed, stored
    /// as the app stores it (TestData.TakeDown); <paramref name="setup"/> sets anything else.
    /// </summary>
    public static Task<int> AddBookAsync(this ApiFactory factory, string? ownerId = null, string title = "Test book",
        BookStatusEnum status = BookStatusEnum.Available, BookTypeEnums? type = null,
        BookStatusEnum? takenDown = null, Action<Book>? setup = null) => factory.WithDbAsync(async db =>
    {
        var book = TestData.Book(title, type ?? (ownerId == null ? BookTypeEnums.EBook : BookTypeEnums.Paperback), status);
        book.OwnerId = ownerId;
        TestData.TakeDown(book, takenDown);
        setup?.Invoke(book);
        db.Books.Add(book);
        await db.SaveChangesAsync(Ct);
        return book.BookId;
    });
}
