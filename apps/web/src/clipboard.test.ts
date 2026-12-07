import { afterEach, describe, expect, it, vi } from 'vitest';

const desktop = vi.hoisted(() => ({
  value: undefined as
    | { copy?: (input: { text: string; html: string }) => Promise<void> }
    | undefined,
}));
vi.mock('./desktop.js', () => ({
  get desktop() {
    return desktop.value;
  },
}));

const { copyToClipboard } = await import('./clipboard.js');

describe('copyToClipboard', () => {
  afterEach(() => {
    desktop.value = undefined;
    vi.restoreAllMocks();
  });

  it('copies through the desktop app when it is there', async () => {
    const copy = vi.fn().mockResolvedValue(undefined);
    desktop.value = { copy };
    await copyToClipboard('const a = 1;');
    expect(copy).toHaveBeenCalledWith({ text: 'const a = 1;', html: '' });
  });

  it('uses a copy command from the click in browsers', async () => {
    let copied: string | undefined;
    document.execCommand = vi.fn(() => {
      const data = new Map<string, string>();
      const event = new Event('copy', { cancelable: true }) as ClipboardEvent;
      Object.defineProperty(event, 'clipboardData', {
        value: {
          setData: (type: string, value: string) => data.set(type, value),
        },
      });
      document.dispatchEvent(event);
      copied = data.get('text/plain');
      return true;
    });
    await copyToClipboard('echo hi');
    expect(copied).toBe('echo hi');
  });
});
