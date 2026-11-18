import { DefaultHttpStack, DetailedError, Upload } from 'tus-js-client';
import type { PendingAttachment } from './storage.js';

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

const publicId = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
export const attachmentHref = (id: string) =>
  publicId.test(id) ? `/attachments/${id}` : undefined;

export interface UploadCallbacks {
  progress(bytes: number): void;
  accepted(bytes: number): void;
}

export interface UploadAttempt {
  result: Promise<void>;
  stop(): Promise<void>;
}

export function startUpload(
  row: PendingAttachment & { blob: Blob },
  callbacks: UploadCallbacks,
): UploadAttempt {
  const endpoint = new URL('/uploads', window.location.origin).href;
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
      chunkSize: 4 * 1024 * 1024,
      retryDelays: [1000, 3000, 5000],
      storeFingerprintForResuming: false,
      httpStack: new DefaultHttpStack({}),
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
        return (
          status === undefined ||
          status === 409 ||
          status === 423 ||
          status >= 500
        );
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
  const response = await fetch(`/uploads/${id}`, {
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
