using AwesomeAssertions;
using Moq;
using NyriaNest.Api.Tests.TestSupport;
using NyriaNest.Application.Interfaces;
using NyriaNest.Application.Loans;
using NyriaNest.Domain.Enums;

namespace NyriaNest.Api.Tests.Application.Loans;

/// <summary>
/// GetBookStatus and RecalculateBookStatus are plain functions of the book's loan, reservations and admin status,
/// so these tests need no database (#39).
/// </summary>
public class GetBookStatusTests
{
    // GetBookStatus doesn't touch any dependency, so empty mocks are enough.
    // The database context is null on purpose: if the method ever starts using it, these tests will fail loudly.
    private readonly AvailabilityService _service = new(
        Mock.Of<IUserRepo>(),
        Mock.Of<IBookRepo>(),
        dbContext: null!);

    [Theory]
    [InlineData(BookStatusEnum.Lost)]
    [InlineData(BookStatusEnum.Removed)]
    public void LostOrRemoved_WinsOverAnActiveLoan(BookStatusEnum adminStatus)
    {
        var book = TestData.Book();
        book.CheckedOutBy = TestData.Loan(book, TestData.User());
        TestData.TakeDown(book, adminStatus);

        var result = _service.GetBookStatus(book, BookStatusEnum.CheckedOut);

        result.BookStatus.Should().Be(adminStatus);
    }

    [Theory]
    [InlineData(BookStatusEnum.Lost)]
    [InlineData(BookStatusEnum.Removed)]
    public void Recalculate_KeepsLostOrRemoved(BookStatusEnum adminStatus)
    {
        var book = TestData.Book();
        TestData.TakeDown(book, adminStatus);

        _service.RecalculateBookStatus(book);

        book.BookStatus.Should().Be(adminStatus);
    }

    [Fact]
    public void Recalculate_WithReservations_IsReserved()
    {
        var book = TestData.Book(status: BookStatusEnum.CheckedOut);
        book.Reservations.Add(TestData.Reservation(book, TestData.User("next")));

        _service.RecalculateBookStatus(book);

        book.BookStatus.Should().Be(BookStatusEnum.Reserved);
    }

    [Fact]
    public void Recalculate_WithNoReservations_IsAvailable()
    {
        var book = TestData.Book(status: BookStatusEnum.CheckedOut);

        _service.RecalculateBookStatus(book);

        book.BookStatus.Should().Be(BookStatusEnum.Available);
    }

    [Fact]
    public void Recalculate_WhileStillOnLoan_StaysCheckedOut()
    {
        // Cancelling a reservation recalculates while someone else still has the book
        var book = TestData.Book(status: BookStatusEnum.CheckedOut);
        book.CheckedOutBy = TestData.Loan(book, TestData.User("holder"));
        book.Reservations.Add(TestData.Reservation(book, TestData.User("next")));

        _service.RecalculateBookStatus(book);

        book.BookStatus.Should().Be(BookStatusEnum.CheckedOut);
    }

    [Fact]
    public void CheckedOut_WithALoan_IsCheckedOut()
    {
        var book = TestData.Book();
        book.CheckedOutBy = TestData.Loan(book, TestData.User());

        var result = _service.GetBookStatus(book, BookStatusEnum.CheckedOut);

        result.BookStatus.Should().Be(BookStatusEnum.CheckedOut);
    }
}
