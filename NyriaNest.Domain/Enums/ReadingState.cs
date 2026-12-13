namespace NyriaNest.Domain.Enums
{
    /// <summary>
    /// How far a reader has come with a book, set by the reader themselves (#137). It's the reader's,
    /// not the book's. A book the reader hasn't marked is NotStarted; there is no separate "not set".
    /// Saved as a number: never change or reuse a number, only add new states at the end.
    /// </summary>
    public enum ReadingState
    {
        NotStarted = 0,
        Reading = 1,
        Read = 2,
    }
}
