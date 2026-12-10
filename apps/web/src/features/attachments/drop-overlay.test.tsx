import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DropOverlay,
  OVERLAY_SUBTEXT,
  overlayHeading,
} from './drop-overlay.js';

const drag = (
  type: string,
  types: string[] = ['Files'],
  files: File[] = [],
) => {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'dataTransfer', {
    value: {
      types,
      items: { length: files.length || 1 },
      files,
      dropEffect: '',
    },
  });
  act(() => {
    window.dispatchEvent(event);
  });
  return event;
};

const overlay = () => screen.queryByTestId('drop-overlay');

describe('DropOverlay', () => {
  afterEach(() => vi.restoreAllMocks());

  it('ignores text and in-editor drags', () => {
    render(<DropOverlay title="Plan" onFiles={() => {}} />);
    drag('dragenter', ['text/plain']);
    drag('dragenter', ['text/html']);
    expect(overlay()).toBeNull();
  });

  it('shows heading, subtext and announcement for a file drag', () => {
    render(<DropOverlay title="Plan" onFiles={() => {}} />);
    drag('dragenter');
    expect(overlay()).not.toBeNull();
    expect(screen.getByRole('heading').textContent).toBe('Upload to Plan');
    expect(screen.getByText(OVERLAY_SUBTEXT)).toBeTruthy();
    expect(document.querySelector('[aria-live="polite"]')?.textContent).toBe(
      'Upload to Plan',
    );
  });

  it('does not flicker on nested enter/leave', () => {
    render(<DropOverlay title="Plan" onFiles={() => {}} />);
    drag('dragenter');
    drag('dragenter');
    drag('dragleave');
    expect(overlay()).not.toBeNull();
    drag('dragenter');
    drag('dragleave');
    expect(overlay()).not.toBeNull();
    drag('dragleave');
    expect(overlay()).toBeNull();
  });

  it('hides on drop and hands over the files', () => {
    const onFiles = vi.fn();
    render(<DropOverlay title="Plan" onFiles={onFiles} />);
    const file = new File(['a'], 'a.txt');
    drag('dragenter', ['Files'], [file]);
    const event = drag('drop', ['Files'], [file]);
    expect(overlay()).toBeNull();
    expect(event.defaultPrevented).toBe(true);
    expect(onFiles).toHaveBeenCalledWith([file]);
  });

  it('leaves an image dragged within the window to the note, as a move', () => {
    const onFiles = vi.fn();
    render(<DropOverlay title="Plan" onFiles={onFiles} />);
    const image = document.createElement('img');
    document.body.append(image);
    const file = new File(['a'], 'a.png');
    image.dispatchEvent(new Event('dragstart', { bubbles: true }));
    drag('dragenter', ['Files'], [file]);
    expect(overlay()).toBeNull();
    const event = drag('drop', ['Files'], [file]);
    expect(event.defaultPrevented).toBe(false);
    expect(onFiles).not.toHaveBeenCalled();
    window.dispatchEvent(new Event('dragend'));
    image.remove();
  });

  it('hides on Escape and on dragend', () => {
    render(<DropOverlay title="Plan" onFiles={() => {}} />);
    drag('dragenter');
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(overlay()).toBeNull();
    drag('dragenter');
    act(() => {
      window.dispatchEvent(new Event('dragend'));
    });
    expect(overlay()).toBeNull();
  });

  it('counts multiple files', () => {
    render(<DropOverlay title="Plan" onFiles={() => {}} />);
    drag(
      'dragenter',
      ['Files'],
      [new File(['a'], 'a'), new File(['b'], 'b'), new File(['c'], 'c')],
    );
    expect(screen.getByRole('heading').textContent).toBe(
      'Upload 3 files to Plan',
    );
  });

  it('falls back to the app name without an open note', () => {
    expect(overlayHeading(undefined, 1)).toBe('Upload to Note');
    expect(overlayHeading('', 2)).toBe('Upload 2 files to Note');
  });
});
