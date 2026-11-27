// Regenerates every Note icon from apps/desktop/icon/notebook.png, as is
// (transparent, no background):
//   apps/desktop/icon/icon.icns   mac.icon for electron-builder, 16-512 @1x/@2x
//   apps/web/public/*.png         favicon, PWA and apple-touch icons
// macOS only: uses sips and iconutil.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const iconDir = join(root, 'apps/desktop/icon');
const publicDir = join(root, 'apps/web/public');
const source = join(iconDir, 'notebook.png');
const resize = (px, out) =>
  execFileSync('sips', ['-z', `${px}`, `${px}`, source, '--out', out], {
    stdio: 'ignore',
  });

const tmp = mkdtempSync(join(tmpdir(), 'note-icons-'));
try {
  const iconset = join(tmp, 'icon.iconset');
  mkdirSync(iconset);
  for (const px of [16, 32, 128, 256, 512]) {
    resize(px, join(iconset, `icon_${px}x${px}.png`));
    resize(px * 2, join(iconset, `icon_${px}x${px}@2x.png`));
  }
  execFileSync('iconutil', [
    '-c',
    'icns',
    iconset,
    '-o',
    join(iconDir, 'icon.icns'),
  ]);

  resize(32, join(publicDir, 'favicon.png'));
  resize(192, join(publicDir, 'icon-192.png'));
  resize(512, join(publicDir, 'icon-512.png'));
  resize(512, join(publicDir, 'icon-maskable.png'));
  resize(180, join(publicDir, 'apple-touch-icon.png'));
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
