// Clears compiled output in dist/ before tsc runs, so files left from moved
// or deleted sources (old tests, old modules) are neither tested nor packaged.
// dist/release (DMGs and APKs) is kept.
import { readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const dist = join(import.meta.dirname, '..', 'dist');
let entries = [];
try {
  entries = readdirSync(dist);
} catch {
  // No dist yet.
}
for (const name of entries.filter((entry) => entry !== 'release'))
  rmSync(join(dist, name), { recursive: true, force: true });
