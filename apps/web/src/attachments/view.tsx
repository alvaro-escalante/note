import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import {
  CloudDownload,
  Download,
  File as FileIcon,
  FileArchive,
  FileCode,
  Info,
  Loader2,
  MoreHorizontal,
  Music,
  Pause,
  Play,
  Trash2,
  X,
} from 'lucide-react';
import { desktop } from '../desktop.js';
import {
  FILE_KIND_COLOR,
  fileKind as fileKind_,
  fileTypeLabel,
  formatFileSize,
  type FileKind,
} from './file-type.js';
import { ProgressRing, type RingKind } from './progress-ring.js';
import {
  formatMegabytes,
  percent,
  useRingVisible,
  useUploadProgress,
} from './progress.js';
import { type AttachmentEntry, type AttachmentService } from './service.js';
import {
  isPreviewable,
  MAX_CACHED_ATTACHMENT_BYTES,
  MAX_IMAGE_PREVIEW_BYTES,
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

export function AttachmentImage({
  service,
  item,
  className = 'attachment-image',
}: {
  service: AttachmentService;
  item: AttachmentItem;
  className?: string;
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
    if (size > MAX_IMAGE_PREVIEW_BYTES) return;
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
  return src ? <img src={src} alt="" className={className} /> : null;
}

export function AttachmentCard({
  service,
  entry,
  controls = true,
  onError,
  onRemove,
  noteTitle,
}: {
  service: AttachmentService;
  entry: AttachmentEntry;
  controls?: boolean;
  onError?(error: unknown): void;
  onRemove?(): void;
  noteTitle?: () => string;
}) {
  const { item, pending, available } = entry;
  const live = useUploadProgress(item.id, service.progress);
  const ringShown = useRingVisible(live);
  const href = available ? attachmentHref(item.id) : undefined;
  const [downloadState, setDownloadState] = useState<string>();
  const [toast, setToast] = useState<{ path: string }>();
  const download = useRef<AbortController>(null);
  useEffect(() => () => download.current?.abort(), [service, item.id, href]);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(undefined), 5_000);
    return () => clearTimeout(timer);
  }, [toast]);
  const downloadSmall = () => {
    if (download.current && !download.current.signal.aborted) return;
    const controller = new AbortController();
    download.current = controller;
    setDownloadState('pending');
    const signal = AbortSignal.any([
      controller.signal,
      AbortSignal.timeout(30_000),
    ]);
    void service
      .openSmallAttachment(item, signal)
      .then(async (blob) => {
        signal.throwIfAborted();
        if (!blob)
          throw new Error('This attachment is not available on this device.');
        if (desktop?.saveDownload) {
          const path = await desktop.saveDownload({
            name: item.originalName,
            bytes: await blob.arrayBuffer(),
          });
          setToast({ path });
        } else {
          const url = URL.createObjectURL(
            blob.slice(0, blob.size, 'application/octet-stream'),
          );
          const link = document.createElement('a');
          link.href = url;
          link.download = item.originalName;
          link.click();
          setTimeout(() => URL.revokeObjectURL(url), 1_000);
        }
        setDownloadState(undefined);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        const message = !navigator.onLine
          ? "Can't download while offline."
          : error instanceof Error
            ? error.message
            : 'Could not download attachment.';
        setDownloadState(message);
      })
      .finally(() => {
        if (download.current === controller) download.current = null;
      });
  };
  const startDownload = () => {
    if (!href) return;
    if (item.size > MAX_CACHED_ATTACHMENT_BYTES) {
      const link = document.createElement('a');
      link.href = href;
      link.download = item.originalName;
      link.click();
      return;
    }
    downloadSmall();
  };
  const invoke = (action: Promise<void>) => {
    void action.catch(onError ?? (() => undefined));
  };
  const name = item.originalName;
  const sizeKnown = Number.isFinite(item.size) && item.size >= 0;
  const busy =
    !available &&
    pending !== undefined &&
    pending.state !== 'cancelled' &&
    pending.state !== 'uploaded';
  const kind: RingKind | undefined = live
    ? live.status
    : pending?.state === 'paused'
      ? 'wait'
      : pending?.state === 'failed'
        ? 'err'
        : undefined;
  const showRing =
    kind !== undefined &&
    (kind !== 'uploading' || ringShown) &&
    (busy || kind === 'done');
  const sent = live ? live.sent : (pending?.acceptedBytes ?? 0);
  const pct = sizeKnown ? percent({ sent, size: item.size }) : 0;
  const ringLabel = `Upload progress: ${name}`;
  const ring = kind && (
    <ProgressRing
      kind={kind}
      percent={pct}
      dark={isPreviewable(item)}
      label={ringLabel}
      onCancel={
        controls && pending?.blob
          ? () => invoke(service.cancel(item.id))
          : undefined
      }
      onRetry={controls ? () => invoke(service.resume(item.id)) : undefined}
    />
  );
  const status = downloadState && (
    <span className="file-card-status" role="status">
      {downloadState === 'pending' ? 'Preparing download…' : downloadState}
    </span>
  );
  const removeBadge = controls && onRemove && (
    <button
      type="button"
      className="file-card-remove"
      aria-label={`Remove ${name} from note`}
      title="Remove from note"
      onClick={(event) => {
        event.stopPropagation();
        onRemove();
      }}
    >
      <X size={12} aria-hidden="true" />
    </button>
  );

  if (isPreviewable(item)) {
    return (
      <span className="attachment-card attachment-card-image">
        <span className="attachment-image-frame">
          {href && <AttachmentImage service={service} item={item} />}
          {!href && pending?.blob && <PendingPreview blob={pending.blob} />}
          {showRing && <span className="attachment-image-ring">{ring}</span>}
          {(href || (controls && onRemove)) && (
            <span className="attachment-image-actions">
              {href && (
                <button
                  type="button"
                  className="attachment-image-action"
                  aria-label={`Download ${name}`}
                  title="Download"
                  disabled={downloadState === 'pending'}
                  onClick={(event) => {
                    event.stopPropagation();
                    startDownload();
                  }}
                >
                  {downloadState === 'pending' ? (
                    <Loader2
                      size={16}
                      className="file-card-spinner"
                      aria-hidden="true"
                    />
                  ) : (
                    <Download size={16} aria-hidden="true" />
                  )}
                </button>
              )}
              {controls && onRemove && (
                <button
                  type="button"
                  className="attachment-image-action"
                  aria-label={`Remove ${name} from note`}
                  title="Remove from note"
                  onClick={(event) => {
                    event.stopPropagation();
                    onRemove();
                  }}
                >
                  <Trash2 size={16} aria-hidden="true" />
                </button>
              )}
            </span>
          )}
        </span>
        {status}
      </span>
    );
  }

  const fileKind = fileKind_(name, item.mime);
  const type = fileTypeLabel(name, item.mime);
  const onKey = (event: KeyboardEvent) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      event.stopPropagation();
      startDownload();
    }
  };
  return (
    <span
      className="file-card"
      data-busy={busy ? 'true' : undefined}
      onMouseDown={(event) => event.stopPropagation()}
    >
      <span className="file-card-slot">
        <span
          className="file-card-tile"
          style={{ background: FILE_KIND_COLOR[fileKind] }}
          data-hidden={showRing ? 'true' : undefined}
          role={href ? 'button' : undefined}
          tabIndex={href ? 0 : -1}
          aria-label={href ? `Download ${name}` : undefined}
          title={href ? `Download ${name}` : undefined}
          onClick={startDownload}
          onKeyDown={onKey}
        >
          <FileGlyph kind={fileKind} />
        </span>
        {showRing && <span className="file-card-ring">{ring}</span>}
      </span>
      <span className="file-card-body">
        <span
          className="file-card-name"
          title={name}
          role={href ? 'button' : undefined}
          tabIndex={href ? 0 : undefined}
          onClick={startDownload}
          onKeyDown={onKey}
        >
          {name}
        </span>
        <span className="file-card-meta">
          {busy ? (
            kind === 'wait' ? (
              'Waiting for connection'
            ) : pending?.state === 'failed' ? (
              (pending.error ?? 'Upload failed')
            ) : (
              `${formatMegabytes(sent)} of ${formatMegabytes(item.size)}`
            )
          ) : (
            <>
              Download <b>{type}</b>
              {sizeKnown && (
                <span className="file-card-size">
                  {'  '}
                  {formatFileSize(item.size)}
                </span>
              )}
            </>
          )}
        </span>
        {status}
      </span>
      {busy ? (
        controls && (
          <span className="file-card-pill">
            {pending?.state === 'queued' && (
              <IconButton
                label={`Pause upload: ${name}`}
                tip="Pause"
                onClick={() => invoke(service.pause(item.id))}
              >
                <Pause size={20} aria-hidden="true" />
              </IconButton>
            )}
            {pending?.state === 'paused' && (
              <IconButton
                label={`Resume upload: ${name}`}
                tip="Resume"
                onClick={() => invoke(service.resume(item.id))}
              >
                <Play size={20} aria-hidden="true" />
              </IconButton>
            )}
            {pending?.blob && (
              <IconButton
                label={`Cancel upload: ${name}`}
                tip="Cancel"
                onClick={() => invoke(service.cancel(item.id))}
              >
                <X size={20} aria-hidden="true" />
              </IconButton>
            )}
          </span>
        )
      ) : (
        <span className="file-card-pill">
          <IconButton
            label={`Download ${name}`}
            tip="Download"
            disabled={!href}
            onClick={startDownload}
          >
            {downloadState === 'pending' ? (
              <Loader2
                size={20}
                className="file-card-spinner"
                aria-hidden="true"
              />
            ) : (
              <CloudDownload size={20} aria-hidden="true" />
            )}
          </IconButton>
          <InfoButton
            item={item}
            type={type}
            createdAt={pending?.createdAt}
            noteTitle={noteTitle}
          />
          <MoreButton
            name={name}
            canDownload={Boolean(href)}
            onDownload={startDownload}
            onRemove={controls ? onRemove : undefined}
          />
        </span>
      )}
      {removeBadge}
      {toast && (
        <span className="file-card-toast" role="status">
          Saved to Downloads
          {desktop?.showInFolder && (
            <button
              type="button"
              onClick={() => void desktop?.showInFolder?.(toast.path)}
            >
              Show in Finder
            </button>
          )}
        </span>
      )}
    </span>
  );
}

function PendingPreview({ blob }: { blob: Blob }) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    const next = URL.createObjectURL(blob);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [blob]);
  return url ? (
    <img
      src={url}
      alt=""
      className="attachment-image attachment-image-pending"
    />
  ) : null;
}

function FileGlyph({ kind }: { kind: FileKind }) {
  switch (kind) {
    case 'spreadsheet':
      return <b className="file-card-letter">X</b>;
    case 'document':
      return <b className="file-card-letter">W</b>;
    case 'presentation':
      return <b className="file-card-letter">P</b>;
    case 'pdf':
      return <b className="file-card-letter file-card-letter-pdf">PDF</b>;
    case 'archive':
      return <FileArchive size={24} color="#fff" aria-hidden="true" />;
    case 'audio':
      return <Music size={24} color="#fff" aria-hidden="true" />;
    case 'video':
      return <Play size={24} color="#fff" aria-hidden="true" />;
    case 'code':
      return <FileCode size={24} color="#fff" aria-hidden="true" />;
    default:
      return <FileIcon size={24} color="#fff" aria-hidden="true" />;
  }
}

function IconButton({
  label,
  tip,
  onClick,
  disabled,
  children,
  ...rest
}: {
  label: string;
  tip: string;
  onClick(): void;
  disabled?: boolean;
  children: ReactNode;
  'aria-expanded'?: boolean;
  'aria-haspopup'?: 'menu' | 'dialog';
}) {
  return (
    <button
      type="button"
      className="file-card-button"
      aria-label={label}
      title={tip}
      disabled={disabled}
      onClick={(event) => {
        event.stopPropagation();
        onClick();
      }}
      {...rest}
    >
      {children}
    </button>
  );
}

function usePopover() {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (event: Event) => {
      if (
        event instanceof KeyboardEvent
          ? event.key === 'Escape'
          : !root.current?.contains(event.target as Node)
      )
        setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);
  return { open, setOpen, root };
}

function InfoButton({
  item,
  type,
  createdAt,
  noteTitle,
}: {
  item: AttachmentItem;
  type: string;
  createdAt?: number;
  noteTitle?: () => string;
}) {
  const { open, setOpen, root } = usePopover();
  return (
    <span className="file-card-popover-root" ref={root}>
      <IconButton
        label={`File info: ${item.originalName}`}
        tip="Info"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen(!open)}
      >
        <Info size={20} aria-hidden="true" />
      </IconButton>
      {open && (
        <span
          className="file-card-popover"
          role="dialog"
          aria-label="File info"
        >
          <dl>
            <dt>Name</dt>
            <dd>{item.originalName}</dd>
            <dt>Type</dt>
            <dd>{type}</dd>
            <dt>Size</dt>
            <dd>
              {Number.isFinite(item.size)
                ? `${item.size.toLocaleString()} bytes`
                : '—'}
            </dd>
            <dt>Uploaded</dt>
            <dd>{createdAt ? new Date(createdAt).toLocaleString() : '—'}</dd>
            <dt>Note</dt>
            <dd>{noteTitle?.() || 'Untitled'}</dd>
          </dl>
        </span>
      )}
    </span>
  );
}

function MoreButton({
  name,
  canDownload,
  onDownload,
  onRemove,
}: {
  name: string;
  canDownload: boolean;
  onDownload(): void;
  onRemove?(): void;
}) {
  const { open, setOpen, root } = usePopover();
  const run = (action: () => void) => () => {
    setOpen(false);
    action();
  };
  return (
    <span className="file-card-popover-root" ref={root}>
      <IconButton
        label={`More actions: ${name}`}
        tip="More"
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen(!open)}
      >
        <MoreHorizontal size={20} aria-hidden="true" />
      </IconButton>
      {open && (
        <span className="file-card-menu" role="menu">
          <button
            type="button"
            role="menuitem"
            disabled={!canDownload}
            onClick={run(onDownload)}
          >
            Download
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={run(
              () => void navigator.clipboard?.writeText(name).catch(() => {}),
            )}
          >
            Copy file name
          </button>
          {onRemove && (
            <button type="button" role="menuitem" onClick={run(onRemove)}>
              Remove from note
            </button>
          )}
        </span>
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
