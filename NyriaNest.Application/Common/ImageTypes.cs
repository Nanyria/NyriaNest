namespace NyriaNest.Application.Common
{
    /// <summary>
    /// The image types users may upload (profile pictures, book covers): PNG, JPEG and WebP.
    /// The type comes from the file's first bytes, never from its name or the browser's
    /// content type, so a renamed SVG (which can carry script) or any other file is turned away.
    /// </summary>
    public static class ImageTypes
    {
        public readonly record struct ImageType(string Extension, string ContentType);

        private static readonly (ImageType Type, Func<byte[], bool> Matches)[] Types =
        [
            (new("png", "image/png"), h => h.AsSpan().StartsWith(new byte[] { 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A })),
            (new("jpg", "image/jpeg"), h => h.AsSpan().StartsWith(new byte[] { 0xFF, 0xD8, 0xFF })),
            (new("webp", "image/webp"), h => h.Length >= 12 && h.AsSpan(0, 4).SequenceEqual("RIFF"u8) && h.AsSpan(8, 4).SequenceEqual("WEBP"u8)),
        ];

        /// <summary>The file's type from its first bytes, or null when it's none of the allowed ones.</summary>
        public static async Task<ImageType?> DetectAsync(UploadedFile file, CancellationToken ct = default)
        {
            var header = new byte[12];
            await using var stream = file.OpenReadStream();
            var read = await stream.ReadAtLeastAsync(header, header.Length, throwOnEndOfStream: false, ct);
            var start = header[..read];

            foreach (var (type, matches) in Types)
            {
                if (matches(start))
                    return type;
            }
            return null;
        }

        /// <summary>The content type for an extension this class gave out ("png", "jpg", "webp"), or null.</summary>
        public static string? ContentTypeFor(string extension) =>
            Types.Select(t => t.Type).Where(t => t.Extension == extension).Select(t => t.ContentType).FirstOrDefault();
    }
}
