import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AttachmentService } from '../service.js';
import type { AttachmentItem } from '../storage.js';
import { DownloadToasts } from '../../downloads/toast.js';
import { AttachmentCard } from '../view.js';
import {
  emptyUploadProgress,
  flushUploads,
  setUpload,
} from '../upload/progress.js';

const item: AttachmentItem = {
  id: '11111111-1111-1111-1111-111111111111',
  noteId: 'note',
  originalName: 'quarterly-report-final-version-with-a-very-long-name.csv',
  mime: 'text/csv',
  size: 2_400_000,
};

const fakeService = (open: () => Promise<Blob | undefined>) =>
  ({
    progress: emptyUploadProgress(),
    downloadFile: vi.fn(open),
    cancel: vi.fn(() => Promise.resolve()),
    resume: vi.fn(() => Promise.resolve()),
    pause: vi.fn(() => Promise.resolve()),
  }) as unknown as AttachmentService & {
    downloadFile: ReturnType<typeof vi.fn>;
  };

afterEach(() => {
  vi.restoreAllMocks();
});

const small = { ...item, size: 1_500_000 };

describe('AttachmentCard', () => {
  it('renders the name with tooltip and "Download CSV 2.4 MB"', () => {
    const service = fakeService(() => Promise.resolve(new Blob(['a'])));
    const { container } = render(
      <AttachmentCard service={service} entry={{ item, available: true }} />,
    );
    const name = container.querySelector('.file-card-name');
    expect(name?.getAttribute('title')).toBe(item.originalName);
    expect(container.textContent).toContain('Download CSV');
    expect(container.querySelector('.file-card-size')?.textContent).toContain(
      '2.4 MB',
    );
  });

  it('labels every control and downloads from the tile with Enter', async () => {
    const service = fakeService(() => Promise.resolve(new Blob(['a'])));
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
    const onRemove = vi.fn();
    render(
      <AttachmentCard
        service={service}
        entry={{ item: small, available: true }}
        onRemove={onRemove}
      />,
    );
    for (const button of screen.getAllByRole('button'))
      expect(
        button.getAttribute('aria-label') ?? button.textContent,
      ).toBeTruthy();
    const tile = screen.getAllByLabelText(`Download ${small.originalName}`)[0]!;
    await act(async () => {
      fireEvent.keyDown(tile, { key: 'Enter' });
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(service.downloadFile).toHaveBeenCalled();
    expect(click).toHaveBeenCalled();
    fireEvent.click(
      screen.getByLabelText(`Remove ${small.originalName} from note`),
    );
    expect(onRemove).toHaveBeenCalled();
  });

  it('shows the offline message when the file is not cached', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const service = fakeService(() => Promise.reject(new Error('net')));
    render(
      <>
        <DownloadToasts />
        <AttachmentCard
          service={service}
          entry={{ item: small, available: true }}
        />
      </>,
    );
    await act(async () => {
      fireEvent.keyDown(
        screen.getAllByLabelText(`Download ${small.originalName}`)[0]!,
        { key: ' ' },
      );
      await Promise.resolve();
      await Promise.resolve();
    });
    expect((await screen.findByRole('status')).textContent).toContain(
      "Can't download while offline.",
    );
  });

  it('keeps the ring in the same tile slot while uploading', () => {
    const service = fakeService(() => Promise.resolve(undefined));
    setUpload(service.progress, item.id, {
      status: 'uploading',
      sent: 1_000_000,
      size: item.size,
      startedAt: Date.now() - 1_000,
    });
    flushUploads(service.progress);
    const { container } = render(
      <AttachmentCard
        service={service}
        entry={{
          item,
          available: false,
          pending: {
            ...item,
            createdAt: Date.now(),
            state: 'queued',
            acceptedBytes: 1_000_000,
            blob: new Blob(['a']),
          },
        }}
      />,
    );
    const slot = container.querySelector('.file-card-slot');
    expect(slot?.querySelector('.file-card-ring')).not.toBeNull();
    expect(
      screen.getByLabelText(`Cancel upload: ${item.originalName}`),
    ).toBeTruthy();
  });

  it('opens a clicked image in a preview that Escape closes', async () => {
    const photo = { ...item, originalName: 'photo.png', mime: 'image/png' };
    const service = Object.assign(
      fakeService(() => Promise.resolve(undefined)),
      { preview: vi.fn(() => Promise.resolve(new Blob(['png']))) },
    );
    URL.createObjectURL = vi.fn(() => 'blob:photo');
    URL.revokeObjectURL = vi.fn();
    const { container } = render(
      <AttachmentCard
        service={service}
        entry={{ item: photo, available: true }}
      />,
    );
    await act(async () => {
      await Promise.resolve();
    });
    const image = container.querySelector('.attachment-image');
    expect(image).toBeTruthy();
    // Cmd-click is for moving the image.
    fireEvent.click(image!, { metaKey: true });
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(image!);
    expect(screen.getByRole('dialog', { name: 'photo.png' })).toBeTruthy();
    await act(async () => {
      await Promise.resolve();
    });
    expect(document.querySelector('.image-preview-image')).toBeTruthy();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('does not open the preview from the image buttons', () => {
    const photo = { ...item, originalName: 'photo.png', mime: 'image/png' };
    const service = Object.assign(
      fakeService(() => Promise.resolve(undefined)),
      { preview: vi.fn(() => Promise.resolve(undefined)) },
    );
    render(
      <AttachmentCard
        service={service}
        entry={{ item: photo, available: true }}
        onRemove={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByLabelText('Remove photo.png from note'));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
