// Turns any picture the user picks into a book cover before it's uploaded (#37):
// scaled down to fit within 600 x 900, never cropped or enlarged, as WebP (or
// JPEG where the browser can't make WebP). One size serves the cards and the
// book dialog. A phone photo becomes about 100-200 KB, and redrawing it on a
// canvas also drops its EXIF data (camera, GPS).

export const COVER_MAX_WIDTH = 600;
export const COVER_MAX_HEIGHT = 900;
// The API's limit; it applies to the shrunk picture, not the one picked
const MAX_BYTES = 2 * 1024 * 1024;

export class CoverError extends Error {}

export async function prepareCoverImage(file: File): Promise<{ blob: Blob; fileName: string }> {
  if (!file.type.startsWith('image/')) {
    throw new CoverError("That file isn't a picture.");
  }

  let bitmap: ImageBitmap;
  try {
    // Follows the photo's own rotation (EXIF), so phone photos aren't sideways
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new CoverError("Picture couldn't be read. Formats allowed: JPEG, PNG or WebP.");
  }

  // Fit within the box, keeping the shape; small pictures keep their size
  const scale = Math.min(1, COVER_MAX_WIDTH / bitmap.width, COVER_MAX_HEIGHT / bitmap.height);
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d')!;
  context.imageSmoothingQuality = 'high';
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  let blob = await toBlob(canvas, 'image/webp', 0.85);
  if (blob?.type !== 'image/webp') {
    blob = await toBlob(canvas, 'image/jpeg', 0.88);
  }
  // Very detailed pictures: try once more, smaller
  if (blob && blob.size > MAX_BYTES) {
    blob = await toBlob(canvas, 'image/jpeg', 0.7);
  }
  if (!blob || blob.size > MAX_BYTES) {
    throw new CoverError("Picture too large for conversion, use a smaller image.");
  }

  const extension = blob.type === 'image/webp' ? 'webp' : 'jpg';
  return { blob, fileName: `cover.${extension}` };
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}
