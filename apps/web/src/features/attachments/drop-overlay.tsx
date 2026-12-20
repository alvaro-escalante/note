import branding from '../../../../desktop/src/shared/branding.json' with { type: 'json' };
import { useEffect, useRef, useState } from 'react';
import {
  dropOutbound,
  localDragActive,
  outboundActive,
} from './download/drag-out.js';
import { t } from '../../shared/i18n/i18n.js';
import { draggedImage, noteRowAt } from './drag-copy.js';
import { MAX_UPLOAD_BYTES, oversizedFilesMessage } from './storage.js';

export const ATTACH_FILES_EVENT = 'notex:attach-files';
const pending: File[] = [];

export const queueFilesForNextNote = (files: File[]): void => {
  pending.push(...files);
};

export const takePendingFiles = (): File[] => pending.splice(0, pending.length);

export const dispatchAttachFiles = (files: File[]): void => {
  window.dispatchEvent(
    new CustomEvent<File[]>(ATTACH_FILES_EVENT, { detail: files }),
  );
};

export const hasFiles = (event: DragEvent): boolean => {
  // An image dragged out of a note and back in, or within the note, is a
  // move, not an upload.
  if (outboundActive() || localDragActive()) return false;
  return Array.from(event.dataTransfer?.types ?? []).includes('Files');
};

export const overlayHeading = (
  title: string | undefined,
  count: number,
): string => {
  const target = title || branding.APP_NAME;
  return count > 1
    ? t('Upload {count} files to {target}', { count, target })
    : t('Upload to {target}', { target });
};

export const OVERLAY_SUBTEXT = t(
  'Drop to attach. Images appear inline, other files as cards. Up to 500 MB per file.',
);

export const DropOverlay = ({
  title,
  onFiles,
}: {
  title?: string;
  onFiles: (files: File[]) => void;
}) => {
  const [count, setCount] = useState<number | undefined>(undefined);
  const depth = useRef(0);
  const onFilesRef = useRef(onFiles);
  onFilesRef.current = onFiles;

  useEffect(() => {
    const hide = () => {
      depth.current = 0;
      setCount(undefined);
    };
    const enter = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.stopPropagation();
      depth.current += 1;
      setCount(event.dataTransfer?.items.length ?? 1);
    };
    const leave = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.stopPropagation();
      depth.current = Math.max(0, depth.current - 1);
      if (depth.current === 0) setCount(undefined);
    };
    // Capture phase on window: the editor underneath never sees file drags,
    // so ProseMirror shows no drop cursor and never handles the drop itself.
    // An image from the open note dropped on a note in the column is copied
    // there (use-note-row-drop.ts), not moved within this note.
    const copying = (event: DragEvent) =>
      !!draggedImage() && !!noteRowAt(event);
    const over = (event: DragEvent) => {
      if (copying(event)) return;
      if (outboundActive()) {
        event.preventDefault();
        if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
        return;
      }
      if (!hasFiles(event)) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    };
    const drop = (event: DragEvent) => {
      if (copying(event)) return;
      if (outboundActive()) {
        event.preventDefault();
        event.stopPropagation();
        dropOutbound(event);
        return;
      }
      if (!hasFiles(event)) return;
      event.preventDefault();
      event.stopPropagation();
      hide();
      const files = Array.from(event.dataTransfer?.files ?? []);
      if (files.length) onFilesRef.current(files);
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') hide();
    };
    window.addEventListener('dragenter', enter, true);
    window.addEventListener('dragleave', leave, true);
    window.addEventListener('dragover', over, true);
    window.addEventListener('drop', drop, true);
    window.addEventListener('dragend', hide);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('dragenter', enter, true);
      window.removeEventListener('dragleave', leave, true);
      window.removeEventListener('dragover', over, true);
      window.removeEventListener('drop', drop, true);
      window.removeEventListener('dragend', hide);
      window.removeEventListener('keydown', key);
    };
  }, []);

  const heading = count === undefined ? '' : overlayHeading(title, count);
  return (
    <>
      <div className="sr-only" aria-live="polite">
        {heading}
      </div>
      {count !== undefined && (
        <div className="drop-overlay" data-testid="drop-overlay">
          <svg
            width="170"
            height="116"
            viewBox="0 0 170 116"
            aria-hidden="true"
          >
            <g transform="rotate(-9 52 62)">
              <rect
                x="22"
                y="30"
                width="62"
                height="48"
                rx="6"
                fill="#AFA9EC"
              />
              <path d="M45 44 L45 64 L62 54 Z" fill="#fff" />
            </g>
            <g>
              <rect
                x="52"
                y="10"
                width="66"
                height="50"
                rx="6"
                fill="#85B7EB"
              />
              <circle cx="104" cy="26" r="5" fill="#FAC775" />
              <path d="M52 60 L74 36 L92 52 L104 44 L118 60 Z" fill="#185FA5" />
            </g>
            <g transform="rotate(9 118 66)">
              <rect
                x="92"
                y="34"
                width="52"
                height="64"
                rx="6"
                fill="#FAEEDA"
              />
              <rect
                x="100"
                y="46"
                width="32"
                height="5"
                rx="2.5"
                fill="#BA7517"
              />
              <rect
                x="100"
                y="58"
                width="26"
                height="5"
                rx="2.5"
                fill="#EF9F27"
              />
              <rect
                x="100"
                y="70"
                width="30"
                height="5"
                rx="2.5"
                fill="#EF9F27"
              />
            </g>
          </svg>
          <h2 className="drop-overlay-heading">{heading}</h2>
          <p className="drop-overlay-subtext">{OVERLAY_SUBTEXT}</p>
        </div>
      )}
    </>
  );
};

/**
 * Files dropped on the editor pane: attached to the open note, or to a new
 * one. Files over the upload limit are left out and `report` says so.
 */
export const attachDroppedFiles = (
  files: File[],
  {
    noteOpen,
    newNote,
    report,
  }: {
    noteOpen: boolean;
    newNote: () => void;
    report: (message: string) => void;
  },
) => {
  const message = oversizedFilesMessage(files);
  const allowed = message
    ? files.filter((file) => file.size <= MAX_UPLOAD_BYTES)
    : files;
  if (message) report(message);
  if (!allowed.length) return;
  if (noteOpen) dispatchAttachFiles(allowed);
  else {
    queueFilesForNextNote(allowed);
    newNote();
  }
};
