import { useSyncExternalStore } from 'react';
import { uploadProgress, type UploadProgressStore } from '../progress.js';

export const useUploadList = (store: UploadProgressStore = uploadProgress) =>
  useSyncExternalStore(store.subscribeAll, store.list);
