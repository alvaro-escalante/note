import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DownloadToasts, trackDownload } from './toast.js';

afterEach(() => {
  vi.useRealTimers();
});

describe('download card', () => {
  it('shows progress, then saved, then slides away', async () => {
    vi.useFakeTimers();
    const { container } = render(<DownloadToasts />);
    let report: (fraction: number) => void = () => undefined;
    let finish: (path?: string) => void = () => undefined;
    let done: Promise<string | undefined> = Promise.resolve(undefined);
    act(() => {
      done = trackDownload(
        'Report.pdf',
        (progress) =>
          new Promise<string | undefined>((resolve) => {
            report = progress;
            finish = resolve;
          }),
      );
    });
    expect(screen.getByText('Report.pdf')).toBeTruthy();
    const tile = container.querySelector('.download-toast-icon');
    expect(tile?.getAttribute('data-kind')).toBe('pdf');
    expect(tile?.textContent).toBe('PDF');
    expect(container.querySelector('.download-toast-spinner')).toBeTruthy();
    expect(container.textContent).toContain('Preparing download…');
    act(() => report(0.42));
    expect(container.textContent).toContain('Downloading… 42%');
    await act(async () => {
      finish();
      await done;
    });
    expect(container.textContent).toContain('Download ready');
    expect(container.querySelector('.download-toast-spinner')).toBeNull();
    act(() => vi.advanceTimersByTime(3_600));
    expect(
      container.querySelector('.download-toast')?.getAttribute('data-leaving'),
    ).toBe('true');
    act(() => vi.advanceTimersByTime(400));
    expect(container.querySelector('.download-toast')).toBeNull();
  });
});
