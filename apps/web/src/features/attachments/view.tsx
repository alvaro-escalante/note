import {
  useCallback,
  useEffect,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import {
  ChevronLeft,
  CloudDownload,
  Download,
  Info,
  Loader2,
  MoreHorizontal,
  Pause,
  Play,
  Move,
  Trash2,
  X,
} from 'lucide-react';
import { FileGlyph } from './file-card/file-glyph.js';
import {
  FILE_KIND_COLOR,
  fileKind as fileKind_,
  fileTypeLabel,
  formatFileSize,
} from './file-card/file-type.js';
import { ProgressRing, type RingKind } from './upload/progress-ring.js';
import { formatMegabytes, percent } from './upload/progress.js';
import { type AttachmentEntry, type AttachmentService } from './service.js';
import {
  detachBlob,
  isPreviewable,
  MAX_IMAGE_PREVIEW_BYTES,
  type AttachmentItem,
} from './storage.js';
import { attachmentHref } from './download/href.js';
import { t } from '../../shared/i18n/i18n.js';
import { copyToClipboard } from '../../platform/clipboard.js';
import { ImagePreview } from './preview/image-preview.js';
import { useUploadProgress } from './hooks/use-upload-progress.js';
import { useRingVisible } from './hooks/use-ring-visible.js';
import { useImageClick } from './hooks/use-image-click.js';
import { useAttachmentDownload } from './hooks/use-attachment-download.js';
import { usePopover } from './hooks/use-popover.js';
import { useStillAttached } from './hooks/use-still-attached.js';
import { useAttachmentEntries } from './hooks/use-attachment-entries.js';

/** The ring for an upload still waiting in the queue. */
const pendingRing = (state?: string): RingKind | undefined => {
  if (state === 'paused') return 'wait';
  if (state === 'failed') return 'err';
  return undefined;
};

export const AttachmentImage = ({
  service,
  item,
  className = 'attachment-image',
}: {
  service: AttachmentService;
  item: AttachmentItem;
  className?: string;
}) => {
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
      if (!url) return;
      // Never leave the <img> pointing at a revoked URL while the next loads.
      const revoked = url;
      setImage((current) => (current?.url === revoked ? undefined : current));
      URL.revokeObjectURL(revoked);
    };
  }, [service, id, noteId, size, mime, originalName]);
  const src =
    image?.id === id && image.service === service ? image.url : undefined;
  return src ? <img src={src} alt="" className={className} /> : null;
};

export const AttachmentCard = ({
  service,
  entry,
  controls = true,
  onError,
  onRemove,
  movable = false,
  noteTitle,
}: {
  service: AttachmentService;
  entry: AttachmentEntry;
  controls?: boolean;
  onError?(error: unknown): void;
  onRemove?(): void;
  /** Shows a grip that drags the image to another place in the note. */
  movable?: boolean;
  noteTitle?: () => string;
}) => {
  const { item, pending, available } = entry;
  const live = useUploadProgress(item.id, service.progress);
  const ringShown = useRingVisible(live);
  const href = available ? attachmentHref(item.id) : undefined;
  const { downloading, startDownload } = useAttachmentDownload(
    service,
    item,
    href,
  );
  const [previewing, setPreviewing] = useState(false);
  const frame = useImageClick(href ? () => setPreviewing(true) : undefined);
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
    : pendingRing(pending?.state);
  const showRing =
    kind !== undefined &&
    (kind !== 'uploading' || ringShown) &&
    (busy || kind === 'done');
  const sent = live ? live.sent : (pending?.acceptedBytes ?? 0);
  const pct = sizeKnown ? percent({ sent, size: item.size }) : 0;
  const ringLabel = t('Upload progress: {name}', { name });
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
  const removeBadge = controls && onRemove && (
    <button
      type="button"
      className="file-card-remove"
      aria-label={t('Remove {name} from note', { name })}
      title={t('Remove from note')}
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
        <span ref={frame} className="attachment-image-frame">
          {href && <AttachmentImage service={service} item={item} />}
          {!href && pending?.blob && <PendingPreview blob={pending.blob} />}
          {showRing && <span className="attachment-image-ring">{ring}</span>}
          {(href || (controls && onRemove)) && (
            <span className="attachment-image-actions">
              {movable && (
                // Not a button: pressing and dragging it drags the whole
                // image (its node view is the drag source).
                <span
                  className="attachment-image-action attachment-image-move"
                  title={t('Drag to move')}
                  aria-hidden="true"
                >
                  <Move size={16} />
                </span>
              )}
              {href && (
                <button
                  type="button"
                  className="attachment-image-action"
                  aria-label={t('Download {name}', { name })}
                  title={t('Download')}
                  disabled={downloading}
                  onClick={(event) => {
                    event.stopPropagation();
                    startDownload();
                  }}
                >
                  {downloading ? (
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
                  aria-label={t('Remove {name} from note', { name })}
                  title={t('Remove from note')}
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
        {previewing && (
          <ImagePreview label={name} close={() => setPreviewing(false)}>
            <AttachmentImage
              service={service}
              item={item}
              className="image-preview-image"
            />
          </ImagePreview>
        )}
      </span>
    );
  }

  const fileKind = fileKind_(name, item.mime);
  const type = fileTypeLabel(name, item.mime);
  const uploadStatus = () => {
    if (kind === 'wait') return t('Waiting for connection');
    if (pending?.state === 'failed') return pending.error ?? t('Upload failed');
    return t('{sent} of {total}', {
      sent: formatMegabytes(sent),
      total: formatMegabytes(item.size),
    });
  };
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
          aria-label={href ? t('Download {name}', { name }) : undefined}
          title={href ? t('Download {name}', { name }) : undefined}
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
            uploadStatus()
          ) : (
            <>
              {t('Download')} <b>{type}</b>
              {sizeKnown && (
                <span className="file-card-size">
                  {'  '}
                  {formatFileSize(item.size)}
                </span>
              )}
            </>
          )}
        </span>
      </span>
      {busy ? (
        controls && (
          <span className="file-card-pill">
            {pending?.state === 'queued' && (
              <IconButton
                label={t('Pause upload: {name}', { name })}
                tip="Pause"
                onClick={() => invoke(service.pause(item.id))}
              >
                <Pause size={20} aria-hidden="true" />
              </IconButton>
            )}
            {pending?.state === 'paused' && (
              <IconButton
                label={t('Resume upload: {name}', { name })}
                tip="Resume"
                onClick={() => invoke(service.resume(item.id))}
              >
                <Play size={20} aria-hidden="true" />
              </IconButton>
            )}
            {pending?.blob && (
              <IconButton
                label={t('Cancel upload: {name}', { name })}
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
            label={t('Download {name}', { name })}
            tip={t('Download')}
            disabled={!href}
            onClick={startDownload}
          >
            {downloading ? (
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
    </span>
  );
};

const PendingPreview = ({ blob }: { blob: Blob }) => {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    // The pending row is saved again as the upload progresses, which in
    // Safari breaks this blob; show an in-memory copy instead.
    let next: string | undefined;
    let live = true;
    void detachBlob(blob)
      .then((copy) => {
        if (!live) return;
        next = URL.createObjectURL(copy);
        setUrl(next);
      })
      .catch(() => undefined);
    return () => {
      live = false;
      if (next) URL.revokeObjectURL(next);
    };
  }, [blob]);
  return url ? (
    <img
      src={url}
      alt=""
      className="attachment-image attachment-image-pending"
    />
  ) : null;
};

const IconButton = ({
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
}) => (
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

const InfoButton = ({
  item,
  type,
  createdAt,
  noteTitle,
}: {
  item: AttachmentItem;
  type: string;
  createdAt?: number;
  noteTitle?: () => string;
}) => {
  const { open, setOpen, root } = usePopover();
  return (
    <span className="file-card-popover-root" ref={root}>
      <IconButton
        label={t('File info: {name}', { name: item.originalName })}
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
          aria-label={t('File info')}
        >
          <dl>
            <dt>Name</dt>
            <dd>{item.originalName}</dd>
            <dt>Type</dt>
            <dd>{type}</dd>
            <dt>Size</dt>
            <dd>
              {Number.isFinite(item.size)
                ? t('{count} bytes', { count: item.size.toLocaleString() })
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
};

const MoreButton = ({
  name,
  canDownload,
  onDownload,
  onRemove,
}: {
  name: string;
  canDownload: boolean;
  onDownload(): void;
  onRemove?(): void;
}) => {
  const { open, setOpen, root } = usePopover();
  const run = (action: () => void) => () => {
    setOpen(false);
    action();
  };
  return (
    <span className="file-card-popover-root" ref={root}>
      <IconButton
        label={t('More actions: {name}', { name })}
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
            {t('Download')}
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={run(() => void copyToClipboard(name).catch(() => {}))}
          >
            {t('Copy file name')}
          </button>
          {onRemove && (
            <button type="button" role="menuitem" onClick={run(onRemove)}>
              {t('Remove from note')}
            </button>
          )}
        </span>
      )}
    </span>
  );
};

const AttachmentRow = ({
  service,
  entry,
  noteTitle,
  openNote,
}: {
  service: AttachmentService;
  entry: AttachmentEntry;
  noteTitle?: string;
  openNote?(id: string): void;
}) => {
  const { item, available, pending } = entry;
  const href = available ? attachmentHref(item.id) : undefined;
  const { downloading, startDownload } = useAttachmentDownload(
    service,
    item,
    href,
  );
  const [previewing, setPreviewing] = useState(false);
  const name = item.originalName;
  const kind = fileKind_(name, item.mime);
  const sizeKnown = Number.isFinite(item.size) && item.size >= 0;
  const uploading =
    pending?.state === 'failed' ? t('Upload failed') : t('Uploading…');
  const meta = [
    noteTitle || 'Untitled',
    available ? sizeKnown && formatFileSize(item.size) : uploading,
  ].filter(Boolean);
  return (
    <li className="attachment-row">
      <span className="attachment-row-thumb">
        {isPreviewable(item) && href ? (
          // The image opens full size right here, without leaving the list.
          <button
            type="button"
            className="attachment-row-preview"
            aria-label={t('Preview {name}', { name })}
            title={t('Preview')}
            onClick={() => setPreviewing(true)}
          >
            <AttachmentImage
              service={service}
              item={item}
              className="attachment-row-image"
            />
          </button>
        ) : (
          <span
            className="attachment-row-tile"
            style={{ background: FILE_KIND_COLOR[kind] }}
          >
            <FileGlyph kind={kind} />
          </span>
        )}
      </span>
      <span className="attachment-row-text">
        <span className="attachment-row-name" title={name}>
          {name}
        </span>
        <span className="attachment-row-meta">{meta.join(' · ')}</span>
      </span>
      <span className="attachment-row-actions">
        {openNote && (
          <button
            type="button"
            className="attachment-row-open"
            onClick={() => openNote(item.noteId)}
          >
            {t('Open note')}
          </button>
        )}
        <button
          type="button"
          className="toolbar-icon"
          aria-label={t('Download {name}', { name })}
          title={t('Download')}
          disabled={!href || downloading}
          onClick={startDownload}
        >
          {downloading ? (
            <Loader2 className="file-card-spinner" aria-hidden="true" />
          ) : (
            <Download aria-hidden="true" />
          )}
        </button>
      </span>
      {previewing && (
        <ImagePreview label={name} close={() => setPreviewing(false)}>
          <AttachmentImage
            service={service}
            item={item}
            className="image-preview-image"
          />
        </ImagePreview>
      )}
    </li>
  );
};

export const AttachmentsView = ({
  service,
  noteId,
  openNote,
  back,
  onError,
  notes,
  noteBody,
  loading,
}: {
  service: AttachmentService;
  noteId?: string;
  openNote?(id: string): void;
  /** Returns to the note open before Attachments, if any. */
  back?(): void;
  onError?(error: unknown): void;
  /** The active notes by id, with their titles. Others' files are hidden. */
  notes?: ReadonlyMap<string, string>;
  /** Reads a note's body, to hide files no longer in it. */
  noteBody?(noteId: string): Promise<unknown>;
  loading?: boolean;
}) => {
  const [failure, setFailure] = useState<string>();
  const handleError = useCallback(
    (error: unknown) => {
      setFailure(
        error instanceof Error
          ? error.message
          : t('Could not load attachments.'),
      );
      onError?.(error);
    },
    [onError],
  );
  const all = useAttachmentEntries(service, noteId, handleError);
  const entries = useStillAttached(
    loading
      ? undefined
      : all?.filter(({ item }) => notes?.has(item.noteId) ?? true),
    noteBody,
  );
  let content: ReactNode;
  if (failure) content = <p role="alert">{failure}</p>;
  else if (!entries)
    content = (
      <p role="status" className="attachment-loading">
        {t('Loading attachments')}{' '}
        <progress aria-label={t('Loading attachments')} />
      </p>
    );
  else if (!entries.length)
    content = <p className="attachments-empty">{t('No attachments yet.')}</p>;
  else
    content = (
      <ul className="attachment-list">
        {entries.map((entry) => (
          <AttachmentRow
            key={entry.item.id}
            entry={entry}
            service={service}
            noteTitle={notes?.get(entry.item.noteId)}
            openNote={openNote}
          />
        ))}
      </ul>
    );
  return (
    <section className="attachments-view" aria-labelledby="attachments-title">
      <header className="attachments-header">
        {back && (
          <button
            type="button"
            className="attachments-back"
            aria-label={t('Back')}
            title={t('Back')}
            onClick={back}
          >
            <ChevronLeft aria-hidden="true" />
          </button>
        )}
        <h2 id="attachments-title">{t('Attachments')}</h2>
      </header>
      {content}
    </section>
  );
};
