import { Check, Pause, RefreshCw, X } from 'lucide-react';
import { t } from '../../../shared/i18n/i18n.js';

export type RingKind = 'wait' | 'uploading' | 'retry' | 'err' | 'done';

const R = 18;
const C = 2 * Math.PI * R;

/** The ring's middle: an icon for a state, or the percent uploaded. */
const RingCenter = ({ kind, percent }: { kind: RingKind; percent: number }) => {
  if (kind === 'wait') return <Pause size={14} aria-hidden="true" />;
  if (kind === 'retry' || kind === 'err')
    return <RefreshCw size={14} aria-hidden="true" />;
  if (kind === 'done') return <Check size={14} aria-hidden="true" />;
  return <span className="upload-ring-percent">{percent}%</span>;
};

export const ringGeometry = (kind: RingKind, p: number, dark = false) => {
  const track = dark ? 'rgba(255,255,255,0.35)' : 'var(--border-strong)';
  let col = dark ? '#fff' : '#EF9F27';
  let dash = `${C} ${C}`;
  let off = C * (1 - p / 100);
  if (kind === 'retry') {
    dash = `${C * 0.28} ${C}`;
    off = 0;
  }
  if (kind === 'err') {
    col = '#E24B4A';
    off = 0;
  }
  if (kind === 'done') {
    col = '#639922';
    off = 0;
  }
  return { track, col, dash, off };
};

export const ProgressRing = ({
  kind,
  percent,
  dark = false,
  label,
  onCancel,
  onRetry,
}: {
  kind: RingKind;
  percent: number;
  dark?: boolean;
  label: string;
  onCancel?(): void;
  onRetry?(): void;
}) => {
  const { track, col, dash, off } = ringGeometry(kind, percent, dark);
  const center = <RingCenter kind={kind} percent={percent} />;
  const ring = (
    <span
      className={`upload-ring upload-ring-${kind}${dark ? ' upload-ring-dark' : ''}`}
      data-kind={kind}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={kind === 'uploading' ? percent : undefined}
    >
      <svg viewBox="0 0 44 44" width="44" height="44" aria-hidden="true">
        <circle
          cx="22"
          cy="22"
          r={R}
          fill="none"
          stroke={kind === 'err' || kind === 'done' ? col : track}
          strokeWidth="3"
          strokeDasharray={kind === 'wait' ? '4 5' : undefined}
        />
        {kind !== 'wait' && (
          <circle
            className="upload-ring-arc"
            cx="22"
            cy="22"
            r={R}
            fill="none"
            stroke={col}
            strokeWidth="3"
            strokeLinecap="round"
            strokeDasharray={dash}
            strokeDashoffset={off}
          />
        )}
      </svg>
      <span
        className="upload-ring-center"
        style={{ color: kind === 'retry' ? '#EF9F27' : undefined }}
      >
        {center}
      </span>
      {kind === 'uploading' && onCancel && (
        <button
          type="button"
          className="upload-ring-cancel"
          aria-label={t('Cancel upload: {name}', { name: label })}
          onClick={(event) => {
            event.stopPropagation();
            onCancel();
          }}
        >
          <X size={14} aria-hidden="true" />
        </button>
      )}
    </span>
  );
  if (kind === 'err' && onRetry)
    return (
      <button
        type="button"
        className="upload-ring-retry-button"
        aria-label={t('Retry upload: {name}', { name: label })}
        onClick={(event) => {
          event.stopPropagation();
          onRetry();
        }}
      >
        {ring}
      </button>
    );
  return ring;
};
