import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  formatBytes,
  type AttachmentEntry,
  type AttachmentService,
} from './service.js';
import {
  isPreviewable,
  MAX_CACHED_ATTACHMENT_BYTES,
  type AttachmentItem,
} from './storage.js';
import { attachmentHref } from './href.js';

export function useAttachmentEntries(
  service: AttachmentService,
  noteId?: string,
  onError?: (error: unknown) => void,
) {
  const [snapshot, setSnapshot] = useState<{
    service: AttachmentService;
    noteId?: string;
    entries: AttachmentEntry[];
  }>();
  useEffect(() => {
    const subscription = service.observe(noteId).subscribe({
      next: (entries) => setSnapshot({ service, noteId, entries }),
      error: onError,
    });
    return () => subscription.unsubscribe();
  }, [service, noteId, onError]);
  return snapshot?.service === service && snapshot.noteId === noteId
    ? snapshot.entries
    : undefined;
}

function AttachmentImage({
  service,
  item,
}: {
  service: AttachmentService;
  item: AttachmentItem;
}) {
  const { id, noteId, size, mime, originalName } = item;
  const [image, setImage] = useState<{
    id: string;
    service: AttachmentService;
    url: string;
  }>();
  useEffect(() => {
    const abort = new AbortController();
    let url: string | undefined;
    if (size > MAX_CACHED_ATTACHMENT_BYTES) return;
    void service
      .preview({ id, noteId, size, mime, originalName }, abort.signal)
      .then((blob) => {
        if (blob && !abort.signal.aborted) {
          url = URL.createObjectURL(blob);
          setImage({ id, service, url });
        }
      })
      .catch(() => undefined);
    return () => {
      abort.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [service, id, noteId, size, mime, originalName]);
  const src =
    image?.id === id && image.service === service ? image.url : undefined;
  return src ? <img src={src} alt="" className="attachment-image" /> : null;
}

export function AttachmentCard({
  service,
  entry,
  controls = true,
  onError,
}: {
  service: AttachmentService;
  entry: AttachmentEntry;
  controls?: boolean;
  onError?(error: unknown): void;
}) {
  const { item, pending, available } = entry;
  const live = useSyncExternalStore(service.subscribe, service.progress);
  const uploading = live?.id === item.id && pending?.state === 'queued';
  const href = available ? attachmentHref(item.id) : undefined;
  const [downloadState, setDownloadState] = useState<string>();
  const download = useRef<AbortController>(null);
  useEffect(() => () => download.current?.abort(), [service, item.id, href]);
  const downloadSmall = () => {
    const controller = new AbortController();
    download.current?.abort();
    download.current = controller;
    setDownloadState('pending');
    const signal = AbortSignal.any([
      controller.signal,
      AbortSignal.timeout(30_000),
    ]);
    void service
      .openSmallAttachment(item, signal)
      .then((blob) => {
        signal.throwIfAborted();
        if (!blob)
          throw new Error('This attachment is not available on this device.');
        const url = URL.createObjectURL(
          blob.slice(0, blob.size, 'application/octet-stream'),
        );
        const link = document.createElement('a');
        link.href = url;
        link.download = item.originalName;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1_000);
        setDownloadState(undefined);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        const message =
          error instanceof Error ? error.message : 'Could not open attachment.';
        setDownloadState(message);
      })
      .finally(() => {
        if (download.current === controller) download.current = null;
      });
  };
  const invoke = (action: Promise<void>) => {
    void action.catch(onError ?? (() => undefined));
  };
  return (
    <span className="attachment-card">
      {href && isPreviewable(item) && (
        <AttachmentImage service={service} item={item} />
      )}
      {href ? (
        <a
          href={href}
          download={item.originalName}
          onClick={(event) => {
            event.stopPropagation();
            if (item.size > MAX_CACHED_ATTACHMENT_BYTES) return;
            event.preventDefault();
            if (!download.current || download.current.signal.aborted)
              downloadSmall();
          }}
        >
          {item.originalName}
        </a>
      ) : (
        <span>{item.originalName}</span>
      )}
      {Number.isFinite(item.size) && item.size >= 0 && (
        <small> · {formatBytes(item.size)}</small>
      )}
      {href && item.size > MAX_CACHED_ATTACHMENT_BYTES && (
        <small> · Download on demand</small>
      )}
      {href && downloadState && (
        <small role="status">
          {downloadState === 'pending'
            ? ' Opening attachment…'
            : ` ${downloadState}`}
        </small>
      )}
      {!available && (
        <small>
          {' '}
          · {uploading ? 'Uploading' : (pending?.state ?? 'Unavailable')}
        </small>
      )}
      {pending && !available && pending.state !== 'cancelled' && (
        <progress
          aria-label={`Upload progress: ${item.originalName}`}
          max={Math.max(item.size, 1)}
          value={uploading ? live.sent : pending.acceptedBytes}
        />
      )}
      {pending?.error && <span role="alert">{pending.error}</span>}
      {controls && pending?.state === 'queued' && (
        <button type="button" onClick={() => invoke(service.pause(item.id))}>
          Pause
        </button>
      )}
      {controls &&
        (pending?.state === 'paused' || pending?.state === 'failed') && (
          <button type="button" onClick={() => invoke(service.resume(item.id))}>
            {pending.state === 'paused' ? 'Resume' : 'Retry'}
          </button>
        )}
      {controls && pending?.blob && (
        <button type="button" onClick={() => invoke(service.cancel(item.id))}>
          Cancel
        </button>
      )}
    </span>
  );
}

export function AttachmentsView({
  service,
  noteId,
  openNote,
  onError,
  allowedNoteIds,
  loading,
}: {
  service: AttachmentService;
  noteId?: string;
  openNote?(id: string): void;
  onError?(error: unknown): void;
  allowedNoteIds?: ReadonlySet<string>;
  loading?: boolean;
}) {
  const [failure, setFailure] = useState<string>();
  const handleError = useCallback(
    (error: unknown) => {
      setFailure(
        error instanceof Error ? error.message : 'Could not load attachments.',
      );
      onError?.(error);
    },
    [onError],
  );
  const entries = useAttachmentEntries(service, noteId, handleError)?.filter(
    ({ item }) => allowedNoteIds?.has(item.noteId) ?? true,
  );
  return (
    <section aria-label="Attachments">
      {failure ? (
        <p role="alert">{failure}</p>
      ) : loading || !entries ? (
        <p role="status" className="attachment-loading">
          Loading attachments <progress aria-label="Loading attachments" />
        </p>
      ) : !entries.length ? (
        <p>No attachments yet.</p>
      ) : (
        <ul className="attachment-list">
          {entries.map((entry) => (
            <li key={entry.item.id}>
              <AttachmentCard
                entry={entry}
                service={service}
                onError={onError}
              />
              {openNote && (
                <button
                  type="button"
                  onClick={() => openNote(entry.item.noteId)}
                >
                  Open note
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
