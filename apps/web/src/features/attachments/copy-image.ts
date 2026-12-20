import { desktop } from '../../platform/desktop.js';

// Browsers take only PNG on the clipboard; other formats are redrawn.
const toPng = async (blob: Blob) => {
  if (blob.type === 'image/png') return blob;
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0);
  bitmap.close();
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (png) => (png ? resolve(png) : reject(new Error('Not an image.'))),
      'image/png',
    ),
  );
};

/** Puts an image on the system clipboard, so it pastes into other apps. */
export const copyImage = async (blob: Blob) => {
  if (desktop?.copyImage) return desktop.copyImage(await blob.arrayBuffer());
  const png = await toPng(blob);
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
};
