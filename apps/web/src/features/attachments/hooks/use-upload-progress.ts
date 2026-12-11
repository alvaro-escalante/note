import { useCallback, useSyncExternalStore } from 'react';
import {
  readUpload,
  subscribeUpload,
  uploadProgress,
  type UploadProgressStore,
} from '../upload/progress.js';

export const useUploadProgress = (
  id: string,
  store: UploadProgressStore = uploadProgress,
) =>
  useSyncExternalStore(
    useCallback(
      (listener) => subscribeUpload(store, id, listener),
      [store, id],
    ),
    () => readUpload(store, id),
  );
