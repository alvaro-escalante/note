import { useSyncExternalStore } from 'react';
import { uploadProgress, type UploadProgressStore } from '../progress.js';

export const useUploadProgress = (
  id: string,
  store: UploadProgressStore = uploadProgress,
) =>
  useSyncExternalStore(
    (listener) => store.subscribe(id, listener),
    () => store.get(id),
  );
