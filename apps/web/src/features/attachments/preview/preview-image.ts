/** Longest edge of a stored image preview, enough for a sharp full-width view. */
const MAX_EDGE = 2048;

const encode = async (canvas: OffscreenCanvas, type: string) => {
  const blob = await canvas.convertToBlob({ type, quality: 0.85 });
  return blob.type === type ? blob : undefined;
};

/**
 * Downscales a large photo so it can be kept in the local image cache.
 * Returns undefined when the platform cannot decode or encode it, or when the
 * result would not be smaller (animated GIFs are left alone).
 */
export const downscaleImage = async (blob: Blob): Promise<Blob | undefined> => {
  if (
    blob.type === 'image/gif' ||
    typeof createImageBitmap !== 'function' ||
    typeof OffscreenCanvas !== 'function'
  )
    return;
  const bitmap = await createImageBitmap(blob);
  try {
    const scale = Math.min(
      1,
      MAX_EDGE / Math.max(bitmap.width, bitmap.height, 1),
    );
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext('2d');
    if (!context) return;
    context.drawImage(bitmap, 0, 0, width, height);
    const preview =
      (await encode(canvas, 'image/webp')) ??
      (blob.type === 'image/png'
        ? undefined
        : await encode(canvas, 'image/jpeg'));
    return preview && preview.size < blob.size ? preview : undefined;
  } finally {
    bitmap.close();
  }
};
