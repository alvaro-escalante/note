import { DefaultHttpStack, DetailedError, Upload } from 'tus-js-client';
import type { PendingAttachment } from './storage.js';
import { apiAuthorization, apiFetch, apiUrl } from '../data/api.js';
import { attachmentHref } from './href.js';
export { attachmentHref };

export class AttachmentHttpError extends Error {
  constructor(readonly status: number) {
    super(`Attachment request failed (HTTP ${status})`);
  }
}

export function httpStatus(error: unknown): number | undefined {
  if (error instanceof AttachmentHttpError) return error.status;
  if (error instanceof DetailedError) {
    return (
      error.originalResponse?.getStatus() || httpStatus(error.causingError)
    );
  }
}

export interface UploadCallbacks {
  progress(bytes: number): void;
  accepted(bytes: number): void;
  retrying?(): void;
}

export interface UploadAttempt {
  result: Promise<void>;
  stop(): Promise<void>;
}

export function startUpload(
  row: PendingAttachment & { blob: Blob },
  callbacks: UploadCallbacks,
): UploadAttempt {
  const endpoint = new URL(apiUrl('/uploads'), window.location.origin).href;
  const uploadUrl = `${endpoint}/${row.id}`;
  let upload: Upload;
  let stopped: () => void;
  const result = new Promise<void>((resolve, reject) => {
    stopped = () => reject(new DOMException('Upload stopped', 'AbortError'));
    upload = new Upload(row.blob, {
      endpoint,
      // Check the stable URL even after a crash between POST and the first PATCH.
      uploadUrl,
      metadata: {
        attachmentId: row.id,
        noteId: row.noteId,
        filename: row.originalName,
        filetype: row.mime,
      },
      chunkSize: 8 * 1024 * 1024,
      retryDelays: [1000, 3000, 5000],
      storeFingerprintForResuming: false,
      httpStack: new DefaultHttpStack({}),
      headers: apiAuthorization(),
      onBeforeRequest: (req) => {
        const url = new URL(req.getURL(), window.location.origin).href;
        if (url !== endpoint && url !== uploadUrl)
          throw new Error('Unexpected upload URL');
      },
      onAfterResponse: async (req, res) => {
        const status = res.getStatus();
        if (req.getMethod() === 'HEAD') {
          if (status >= 200 && status < 300) {
            const offset = Number(res.getHeader('Upload-Offset'));
            if (Number.isSafeInteger(offset)) callbacks.accepted(offset);
          } else if (status !== 404 && status !== 410) {
            // tus would otherwise treat any non-2xx HEAD as permission to POST.
            throw new AttachmentHttpError(status);
          } else callbacks.accepted(0);
        }
      },
      onShouldRetry: (error) => {
        const status = httpStatus(error);
        const retry =
          status === undefined ||
          status === 409 ||
          status === 423 ||
          status >= 500;
        if (retry) callbacks.retrying?.();
        return retry;
      },
      onProgress: (sent) => callbacks.progress(sent),
      onChunkComplete: (_size, accepted) => callbacks.accepted(accepted),
      onSuccess: () => resolve(),
      onError: reject,
    });
    upload.start();
  });
  return {
    result,
    stop: async () => {
      stopped();
      await upload.abort();
    },
  };
}

export async function terminateUpload(id: string, signal: AbortSignal) {
  const response = await apiFetch(`/uploads/${id}`, {
    method: 'DELETE',
    credentials: 'same-origin',
    headers: { 'Tus-Resumable': '1.0.0' },
    signal,
  });
  // Completed uploads are immutable; a concurrent completion wins.
  if (!response.ok && ![404, 409, 410].includes(response.status)) {
    throw new AttachmentHttpError(response.status);
  }
}
