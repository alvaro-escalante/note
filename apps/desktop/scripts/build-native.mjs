// Builds native/window-corners.mm into dist/window-corners.node as one
// universal (arm64 + x86_64) bundle, so the universal app merge sees the same
// file in both slices. macOS only; other platforms skip it.
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import process from 'node:process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

if (process.platform === 'darwin') {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  mkdirSync(join(root, 'dist'), { recursive: true });
  execFileSync(
    'xcrun',
    [
      'clang++',
      '-std=c++17',
      '-fobjc-arc',
      '-O2',
      '-arch',
      'arm64',
      '-arch',
      'x86_64',
      '-mmacosx-version-min=13.0',
      '-bundle',
      '-undefined',
      'dynamic_lookup',
      '-framework',
      'AppKit',
      '-o',
      join(root, 'dist', 'window-corners.node'),
      join(root, 'native', 'window-corners.mm'),
    ],
    { stdio: 'inherit' },
  );
}
