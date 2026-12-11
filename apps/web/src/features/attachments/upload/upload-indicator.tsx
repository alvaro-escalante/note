import { useId, useRef } from 'react';
import { ringGeometry } from './progress-ring.js';
import {
  percent,
  uploadProgress,
  type UploadProgressStore,
} from './progress.js';
import { t } from '../../../shared/i18n/i18n.js';
import { useUploadList } from '../hooks/use-upload-list.js';

const statusText = {
  wait: t('Waiting for connection'),
  retry: t('Retrying'),
  err: t('Failed'),
  done: t('Done'),
} as const;

export const UploadIndicator = ({
  store = uploadProgress,
}: {
  store?: UploadProgressStore;
}) => {
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);
  const active = useUploadList(store).filter((u) => u.status !== 'done');
  if (active.length === 0) return null;
  const size = active.reduce((sum, u) => sum + u.size, 0);
  const sent = active.reduce((sum, u) => sum + Math.min(u.sent, u.size), 0);
  const total = percent({ sent, size });
  const { track, col, dash, off } = ringGeometry('uploading', total);
  const text = t(
    active.length === 1
      ? 'Uploading {count} file, {percent}%'
      : 'Uploading {count} files, {percent}%',
    { count: active.length, percent: total },
  );
  return (
    <>
      <button
        type="button"
        className="upload-indicator"
        popoverTarget={id}
        aria-label={`${text}. ${t('Show uploads')}`}
        onClick={(event) => {
          const { left, top } = event.currentTarget.getBoundingClientRect();
          panel.current?.style.setProperty('--backlinks-left', `${left}px`);
          panel.current?.style.setProperty(
            '--backlinks-bottom',
            `${window.innerHeight - top}px`,
          );
        }}
      >
        <svg viewBox="0 0 44 44" aria-hidden="true">
          <circle
            cx="22"
            cy="22"
            r="18"
            fill="none"
            stroke={track}
            strokeWidth="5"
          />
          <circle
            cx="22"
            cy="22"
            r="18"
            fill="none"
            stroke={col}
            strokeWidth="5"
            strokeLinecap="round"
            strokeDasharray={dash}
            strokeDashoffset={off}
            transform="rotate(-90 22 22)"
            className="upload-ring-arc"
          />
        </svg>
        {text}
      </button>
      <div
        id={id}
        ref={panel}
        popover="auto"
        role="group"
        aria-label="Uploads"
        className="backlinks-popover upload-indicator-popover"
      >
        <ul>
          {active.map((u) => (
            <li key={u.id}>
              <span title={u.name}>{u.name}</span>
              <span>
                {u.status === 'uploading'
                  ? `${percent(u)}%`
                  : statusText[u.status]}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
};
