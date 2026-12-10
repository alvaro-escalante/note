import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ESLint } from 'eslint';

test('UI TypeScript cannot import network transports or fetch directly', async () => {
  const eslint = new ESLint();
  const [result] = await eslint.lintText(
    `import { ApiRepository } from '../data/repository.js';
     import { syncTransport } from '../data/sync-transport.js';
     import { startUpload } from './transport.js';
     import { Upload } from 'tus-js-client';
     export { ApiRepository, syncTransport, startUpload, Upload };
     fetch('/notes');
     globalThis.fetch('/notes');`,
    { filePath: 'apps/web/src/features/attachments/ui-boundary-probe.ts' },
  );
  assert.deepEqual(
    result.messages.map(({ ruleId, severity }) => [ruleId, severity]),
    [
      ...Array.from({ length: 4 }, () => ['no-restricted-imports', 2]),
      ['no-restricted-globals', 2],
      ['no-restricted-properties', 2],
    ],
  );
});
