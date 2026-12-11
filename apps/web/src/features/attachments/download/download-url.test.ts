import { expect, it } from 'vitest';
import { downloadUrl } from './drag-out.js';

it('builds a Chromium DownloadURL with a safe file name', () => {
  expect(
    downloadUrl(
      { mime: 'image/png', originalName: 'Shot 12:30/b.png' },
      'http://localhost:5173/attachments/a0cb9ca6-9791-4934-9555-36b169e8cad8',
    ),
  ).toBe(
    'image/png:Shot 12-30-b.png:http://localhost:5173/attachments/a0cb9ca6-9791-4934-9555-36b169e8cad8',
  );
  expect(downloadUrl({ mime: '', originalName: '' }, 'https://x/y')).toBe(
    'application/octet-stream:image:https://x/y',
  );
});
