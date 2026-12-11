import { act, render, screen } from '@testing-library/react';
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  PROGRESS_INTERVAL_MS,
  RING_DELAY_MS,
  type UploadProgressStore,
  percent,
} from './progress.js';
import { ProgressRing, ringGeometry } from './progress-ring.js';
import { UploadIndicator } from './upload-indicator.js';
import { useUploadProgress } from '../hooks/use-upload-progress.js';
import { useRingVisible } from '../hooks/use-ring-visible.js';
import {
  emptyUploadProgress,
  readUpload,
  setUpload,
  subscribeUpload,
} from './progress.js';

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2025-01-01T00:00:00Z'));
});
afterEach(() => vi.useRealTimers());

describe('UploadProgressStore', () => {
  it('coalesces byte ticks and notifies status changes at once', () => {
    const store = emptyUploadProgress();
    const listener = vi.fn();
    subscribeUpload(store, 'a', listener);
    setUpload(store, 'a', { status: 'uploading', sent: 0, size: 100 });
    expect(listener).toHaveBeenCalledTimes(1);
    for (let sent = 1; sent <= 20; sent++) {
      setUpload(store, 'a', { status: 'uploading', sent });
      vi.advanceTimersByTime(5);
    }
    expect(listener).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(PROGRESS_INTERVAL_MS);
    expect(listener).toHaveBeenCalledTimes(2);
    expect(readUpload(store, 'a')?.sent).toBe(20);
    setUpload(store, 'a', { status: 'err' });
    expect(listener).toHaveBeenCalledTimes(3);
  });

  it('only notifies subscribers of the changed upload', () => {
    const store = emptyUploadProgress();
    const other = vi.fn();
    subscribeUpload(store, 'b', other);
    setUpload(store, 'a', { status: 'uploading', size: 10 });
    expect(other).not.toHaveBeenCalled();
  });

  it('computes a capped percentage', () => {
    expect(percent({ sent: 42, size: 250 })).toBe(16);
    expect(percent({ sent: 300, size: 250 })).toBe(100);
    expect(percent({ sent: 1, size: 0 })).toBe(0);
  });
});

describe('ring visibility', () => {
  const Probe = ({ store }: { store: UploadProgressStore }) => {
    const progress = useUploadProgress('a', store);
    return <span>{useRingVisible(progress) ? 'ring' : 'none'}</span>;
  };

  it('appears only after 400 ms', () => {
    const store = emptyUploadProgress();
    setUpload(store, 'a', { status: 'uploading', size: 10 });
    render(<Probe store={store} />);
    expect(screen.getByText('none')).toBeTruthy();
    act(() => vi.advanceTimersByTime(RING_DELAY_MS - 50));
    expect(screen.getByText('none')).toBeTruthy();
    act(() => vi.advanceTimersByTime(60));
    expect(screen.getByText('ring')).toBeTruthy();
  });
});

describe('ProgressRing', () => {
  it('renders the waiting state with a dashed track', () => {
    const { container } = render(
      <ProgressRing kind="wait" percent={0} label="a.zip" />,
    );
    const ring = container.querySelector('.upload-ring-wait')!;
    expect(ring.querySelector('[stroke-dasharray="4 5"]')).toBeTruthy();
    expect(ring.querySelector('.upload-ring-arc')).toBeNull();
  });

  it('renders the uploading percentage and a cancel X on hover', () => {
    const onCancel = vi.fn();
    render(
      <ProgressRing
        kind="uploading"
        percent={63}
        label="a.zip"
        onCancel={onCancel}
      />,
    );
    expect(screen.getByText('63%')).toBeTruthy();
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe(
      '63',
    );
    screen.getByRole('button', { name: 'Cancel upload: a.zip' }).click();
    expect(onCancel).toHaveBeenCalled();
  });

  it('renders retry, failed and done colours', () => {
    expect(ringGeometry('retry', 10, false).off).toBe(0);
    expect(ringGeometry('err', 10, false).col).toBe('#E24B4A');
    expect(ringGeometry('done', 10, false).col).toBe('#639922');
    expect(ringGeometry('uploading', 50, false).col).toBe('#EF9F27');
    expect(ringGeometry('uploading', 50, true).col).toBe('#fff');
    const onRetry = vi.fn();
    render(
      <ProgressRing kind="err" percent={0} label="a.zip" onRetry={onRetry} />,
    );
    screen.getByRole('button', { name: 'Retry upload: a.zip' }).click();
    expect(onRetry).toHaveBeenCalled();
    for (const kind of ['retry', 'done'] as const) {
      const { container } = render(
        <ProgressRing kind={kind} percent={0} label="x" />,
      );
      expect(container.querySelector(`.upload-ring-${kind}`)).toBeTruthy();
    }
  });
});

describe('UploadIndicator', () => {
  it('summarises active uploads', () => {
    const store = emptyUploadProgress();
    setUpload(store, 'a', {
      status: 'uploading',
      sent: 50,
      size: 100,
      name: 'a',
    });
    setUpload(store, 'b', {
      status: 'uploading',
      sent: 76,
      size: 100,
      name: 'b',
    });
    render(<UploadIndicator store={store} />);
    expect(screen.getByText('Uploading 2 files, 63%')).toBeTruthy();
  });
});

describe('render isolation', () => {
  it('progress ticks cause no editor transactions or sibling renders', () => {
    const store = emptyUploadProgress();
    const editor = new Editor({
      extensions: [StarterKit],
      content: '<p>x</p>',
    });
    const transactions = vi.fn();
    editor.on('transaction', transactions);
    let siblingRenders = 0;
    let ringRenders = 0;
    const Sibling = () => {
      siblingRenders++;
      return null;
    };
    const Ring = () => {
      ringRenders++;
      const progress = useUploadProgress('a', store);
      return <span>{progress?.sent ?? 0}</span>;
    };
    setUpload(store, 'a', { status: 'uploading', sent: 0, size: 1000 });
    render(
      <>
        <Sibling />
        <Ring />
      </>,
    );
    const startRing = ringRenders;
    act(() => {
      for (let sent = 1; sent <= 100; sent++) {
        setUpload(store, 'a', { status: 'uploading', sent: sent * 10 });
        vi.advanceTimersByTime(10);
      }
      vi.advanceTimersByTime(PROGRESS_INTERVAL_MS);
    });
    expect(siblingRenders).toBe(1);
    expect(transactions).not.toHaveBeenCalled();
    // 100 ticks over ~1s collapse to a handful of renders.
    expect(ringRenders - startRing).toBeLessThanOrEqual(8);
    expect(screen.getByText('1000')).toBeTruthy();
    editor.destroy();
  });
});
