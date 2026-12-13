using NyriaNest.Domain.Constants;
using NyriaNest.Domain.Entities;
using NyriaNest.Domain.Enums;

namespace NyriaNest.Api.Tests.TestSupport;

/// <summary>
/// Small builders with sensible defaults. Set only what a test cares about,
/// e.g. <c>TestData.Book(type: BookTypeEnums.EBook)</c>.
/// Note: the database already holds one seeded book, the shared library's e-book (ID 1004).
/// </summary>
public static class TestData
{
    /// <summary>
    /// Takes a book out of circulation the way the app stores it (#134): Lost is the book's own
    /// status, Removed is the admin status. Null leaves the book as it is.
    /// </summary>
    public static void TakeDown(Book book, BookStatusEnum? status)
    {
        if (status == BookStatusEnum.Lost)
            book.BookStatus = BookStatusEnum.Lost;
        else if (status != null)
        {
            book.AdminStatus = status;
            book.AdminStatusSetAt = DateTime.UtcNow;
        }
    }

    public static Book Book(
        string title = "Test book",
        BookTypeEnums type = BookTypeEnums.Paperback,
        BookStatusEnum status = BookStatusEnum.Available) => new()
        {
            Title = title,
            Author = "Test Author",
            BookType = type,
            BookStatus = status,
            Genres = Genres(GenreEnums.Fiction),
            Language = LanguageEnums.English,
            PublicationYear = 2020,
        };

    /// <summary>#136: a book's genres, e.g. <c>b.Genres = TestData.Genres(GenreEnums.Children, GenreEnums.Fantasy)</c>.</summary>
    public static List<BookGenre> Genres(params GenreEnums[] genres) =>
        genres.Select(g => new BookGenre { Genre = g }).ToList();

    public static Book Ebook(string title = "Test e-book") =>
        Book(title, BookTypeEnums.EBook);

    public static User User(string name = "reader", string role = Roles.User) => new()
    {
        UserName = name,
        NormalizedUserName = name.ToUpperInvariant(),
        Email = $"{name}@test.local",
        NormalizedEmail = $"{name}@test.local".ToUpperInvariant(),
        FirstName = "Test",
        LastName = name,
        Role = role,
    };

    /// <summary>A loan of <paramref name="book"/> to <paramref name="user"/>, due in <paramref name="dueInDays"/> days.</summary>
    public static CheckedOutItem Loan(Book book, User user, int dueInDays = 14) => new()
    {
        Book = book,
        BookId = book.BookId,
        User = user,
        UserId = user.Id,
        CheckOutDate = DateTime.UtcNow,
        ReturnDate = DateTime.UtcNow.AddDays(dueInDays),
    };

    /// <summary>A reservation made <paramref name="daysAgo"/> days ago (queue order is by reservation date).</summary>
    public static ReservationItem Reservation(Book book, User user, int daysAgo = 0) => new()
    {
        Book = book,
        BookId = book.BookId,
        User = user,
        UserId = user.Id,
        ReservationDate = DateTime.UtcNow.AddDays(-daysAgo),
    };
}
