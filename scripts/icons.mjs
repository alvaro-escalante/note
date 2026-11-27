// Regenerates every Notex icon from apps/desktop/icon/notebook.png:
//   apps/desktop/icon/icon-1024.png   macOS grid source (824 rounded square)
//   apps/desktop/icon/icon.icns       mac.icon for electron-builder, 16-512 @1x/@2x
//   apps/web/public/*.png             favicon, PWA and apple-touch icons
// macOS only: uses swift, sips and iconutil.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const iconDir = join(root, 'apps/desktop/icon');
const publicDir = join(root, 'apps/web/public');
const run = (cmd, ...args) => execFileSync(cmd, args, { stdio: 'inherit' });
const render = (mode, out) =>
  run(
    'swift',
    join(iconDir, 'render.swift'),
    join(iconDir, 'notebook.png'),
    out,
    mode,
  );
const resize = (from, px, out) =>
  execFileSync('sips', ['-z', `${px}`, `${px}`, from, '--out', out], {
    stdio: 'ignore',
  });

const source = join(iconDir, 'icon-1024.png');
const tmp = mkdtempSync(join(tmpdir(), 'notex-icons-'));
try {
  const bleed = join(tmp, 'bleed-1024.png');
  render('mac', source);
  render('bleed', bleed);

  const iconset = join(tmp, 'icon.iconset');
  run('mkdir', iconset);
  for (const px of [16, 32, 128, 256, 512]) {
    resize(source, px, join(iconset, `icon_${px}x${px}.png`));
    resize(source, px * 2, join(iconset, `icon_${px}x${px}@2x.png`));
  }
  run('iconutil', '-c', 'icns', iconset, '-o', join(iconDir, 'icon.icns'));

  resize(source, 32, join(publicDir, 'favicon.png'));
  resize(source, 192, join(publicDir, 'icon-192.png'));
  resize(source, 512, join(publicDir, 'icon-512.png'));
  resize(bleed, 512, join(publicDir, 'icon-maskable.png'));
  resize(bleed, 180, join(publicDir, 'apple-touch-icon.png'));
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
