import { folderImageMaxLength } from '@note/shared';
import { t } from '../../shared/i18n/i18n.js';

// Covers are shown at up to 56 CSS px; 2x keeps them sharp on Retina.
const size = 112;

/** Crop an image file to a centred square thumbnail data URL. */
export const folderThumbnail = async (file: File): Promise<string> => {
  if (!file.type.startsWith('image/'))
    throw new Error(t('Choose an image file for the folder.'));
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error(t('This image could not be read.'));
  }
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const context = canvas.getContext('2d')!;
  context.imageSmoothingQuality = 'high';
  context.drawImage(
    bitmap,
    (bitmap.width - side) / 2,
    (bitmap.height - side) / 2,
    side,
    side,
    0,
    0,
    size,
    size,
  );
  bitmap.close();
  // Browsers without WebP encoding fall back to PNG; prefer JPEG there.
  let url = canvas.toDataURL('image/webp', 0.86);
  if (!url.startsWith('data:image/webp'))
    url = canvas.toDataURL('image/jpeg', 0.86);
  if (url.length > folderImageMaxLength)
    throw new Error(t('This image is too large to use as a folder cover.'));
  return url;
};
