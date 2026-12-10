/* global console, process */
// Writes .br and .gz next to each built web file so the API serves them
// without compressing on every request (see src/server/web.ts, preCompressed).
// Usage: node apps/api/scripts/precompress.mjs apps/web/dist
import { readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';

const root = process.argv[2];
if (!root) throw new Error('Usage: precompress.mjs <web dist directory>');
const compressible = /\.(?:js|mjs|css|html|wasm|svg|json|webmanifest|txt)$/;

let before = 0;
let after = 0;
for (const entry of await readdir(root, { recursive: true })) {
  const path = join(root, entry);
  if (!compressible.test(path) || !(await stat(path)).isFile()) continue;
  const source = await readFile(path);
  if (source.length < 1024) continue;
  const brotli = brotliCompressSync(source, {
    params: {
      [constants.BROTLI_PARAM_QUALITY]: constants.BROTLI_MAX_QUALITY,
      [constants.BROTLI_PARAM_SIZE_HINT]: source.length,
    },
  });
  const gzip = gzipSync(source, { level: constants.Z_BEST_COMPRESSION });
  // Only keep a compressed copy that is actually smaller.
  if (brotli.length < source.length) await writeFile(`${path}.br`, brotli);
  if (gzip.length < source.length) await writeFile(`${path}.gz`, gzip);
  before += source.length;
  after += Math.min(brotli.length, source.length);
}
console.log(
  `Precompressed ${(before / 1024).toFixed(0)} kB of web files to ${(after / 1024).toFixed(0)} kB (brotli).`,
);
