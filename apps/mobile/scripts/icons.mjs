// Android launcher and splash icons from apps/desktop/icon/notebook.png, as is
// (transparent, no background or plate). macOS only: uses sips.
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..', '..', '..');
const source = join(root, 'apps/desktop/icon/notebook.png');
const res = join(root, 'apps/mobile/android/app/src/main/res');
const sips = (...args) => execFileSync('sips', args, { stdio: 'ignore' });

const densities = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
for (const [name, scale] of Object.entries(densities)) {
  const dir = join(res, `mipmap-${name}`);
  const legacy = Math.round(48 * scale);
  for (const file of ['ic_launcher.png', 'ic_launcher_round.png'])
    sips('-z', `${legacy}`, `${legacy}`, source, '--out', join(dir, file));
  // Adaptive foreground: 108dp canvas, of which launchers show the middle
  // 72dp. The notebook fills most of that so it does not look small.
  const canvas = Math.round(108 * scale);
  const out = join(dir, 'ic_launcher_foreground.png');
  const inner = Math.round(70 * scale);
  sips('-z', `${inner}`, `${inner}`, source, '--out', out);
  sips('-p', `${canvas}`, `${canvas}`, out, '--out', out);
  // Android 12+ splash: same 108dp canvas, but the splash masks it to a 72dp
  // circle, so the notebook is ~46dp to keep its corners inside the circle.
  const splash = join(dir, 'ic_splash.png');
  const mark = Math.round(46 * scale);
  sips('-z', `${mark}`, `${mark}`, source, '--out', splash);
  sips('-p', `${canvas}`, `${canvas}`, splash, '--out', splash);
}
