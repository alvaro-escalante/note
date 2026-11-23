import type { NoteBody } from '@notex/shared';
import { deriveAndHash } from './localContent.js';

globalThis.onmessage = ({
  data,
}: MessageEvent<{ id: number; body: NoteBody }>) => {
  void deriveAndHash(data.body).then(
    (result) => globalThis.postMessage({ id: data.id, result }),
    (error: unknown) =>
      globalThis.postMessage({
        id: data.id,
        error:
          error instanceof Error
            ? error.message
            : 'Document processing failed.',
      }),
  );
};
