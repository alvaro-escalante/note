import { useCallback, useSyncExternalStore } from 'react';
import {
  listUploads,
  subscribeUploads,
  uploadProgress,
  type UploadProgressStore,
} from '../upload/progress.js';

export const useUploadList = (store: UploadProgressStore = uploadProgress) =>
  useSyncExternalStore(
    useCallback((listener) => subscribeUploads(store, listener), [store]),
    () => listUploads(store),
  );
