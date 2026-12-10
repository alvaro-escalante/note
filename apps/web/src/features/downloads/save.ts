import { desktop } from '../../platform/desktop.js';

/**
 * Saves a file the app already holds. On desktop it goes straight to
 * Downloads and the saved path is returned; a browser gets a download link.
 */
export const saveBlob = async (name: string, blob: Blob) => {
  if (desktop?.saveDownload)
    return desktop.saveDownload({ name, bytes: await blob.arrayBuffer() });
  const url = URL.createObjectURL(
    blob.slice(0, blob.size, blob.type || 'application/octet-stream'),
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
  return undefined;
};
