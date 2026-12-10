import { useState } from 'react';
import { desktop } from '../../../platform/desktop.js';
import { type AttachmentService } from '../service.js';
import {
  MAX_CACHED_ATTACHMENT_BYTES,
  type AttachmentItem,
} from '../storage.js';
import { saveBlob } from '../../downloads/save.js';
import { trackDownload } from '../../downloads/toast.js';
import { t } from '../../../shared/i18n/i18n.js';

/** Starts a download on the shared download card; it carries on when the
 * view closes. A browser streams a large file itself. */
export const useAttachmentDownload = (
  service: AttachmentService,
  item: AttachmentItem,
  href: string | undefined,
) => {
  const [downloading, setDownloading] = useState(false);
  const startDownload = () => {
    if (!href || downloading) return;
    if (!desktop?.saveDownload && item.size > MAX_CACHED_ATTACHMENT_BYTES) {
      const link = document.createElement('a');
      link.href = href;
      link.download = item.originalName;
      link.click();
      return;
    }
    setDownloading(true);
    void trackDownload(item.originalName, async (progress) => {
      const blob = await service.downloadFile(
        item,
        new AbortController().signal,
        progress,
      );
      if (!blob)
        throw new Error(t('This attachment is not available on this device.'));
      return saveBlob(item.originalName, blob);
    })
      .catch(() => undefined)
      .finally(() => setDownloading(false));
  };
  return { downloading, startDownload };
};
