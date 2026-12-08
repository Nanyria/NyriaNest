namespace NyriaNest.Application.DTOs.Books
{
    /// <summary>#87: how much of my e-book storage my own EPUB files use, e.g. "34 of 200 MB".</summary>
    public record EbookStorageDto(long UsedBytes, long LimitBytes);
}
