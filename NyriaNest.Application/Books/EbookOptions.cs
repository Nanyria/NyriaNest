namespace NyriaNest.Application.Books
{
    /// <summary>
    /// E-book files (#87): the size limits. Read from the "Ebooks" section.
    /// </summary>
    public class EbookOptions
    {
        public const string SectionName = "Ebooks";

        /// <summary>The largest EPUB file. At most <see cref="EpubService.UploadCeiling"/>, which the upload request is capped at.</summary>
        public int MaxFileSizeMb { get; set; } = 100;

        /// <summary>All of one user's own EPUB files together. The shared library has no limit.</summary>
        public int StorageLimitMb { get; set; } = 200;

        public long MaxFileSizeBytes => MaxFileSizeMb * 1024L * 1024;
        public long StorageLimitBytes => StorageLimitMb * 1024L * 1024;
    }
}
