import assert from 'node:assert/strict';
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { backupProfile } from './profile-backup.js';

test('backs up only storage on first upgrade and name/version changes, retaining two copies', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'notex-backup-test-'));
  t.after(() => rm(root, { recursive: true }));
  const profile = join(root, 'notex');
  const parent = `${profile}-backups`;
  await mkdir(profile);
  await backupProfile(profile, 'notex', '1');
  await assert.rejects(readdir(parent), { code: 'ENOENT' });
  for (const folder of ['IndexedDB', 'Local Storage', 'Cache'])
    await mkdir(join(profile, folder));
  const note = join(profile, 'IndexedDB', 'notes');
  await writeFile(note, 'before rename');
  await backupProfile(profile, 'Notex', '1');
  const [first] = await readdir(parent);
  assert.deepEqual((await readdir(join(parent, first!))).sort(), [
    'IndexedDB',
    'Local Storage',
  ]);
  assert.equal(
    await readFile(join(parent, first!, 'IndexedDB', 'notes'), 'utf8'),
    'before rename',
  );
  await backupProfile(profile, 'Notex', '1');
  assert.deepEqual(await readdir(parent), [first]);
  await writeFile(note, 'after rename');
  await backupProfile(profile, 'Notex', '2');
  await writeFile(note, 'after version 2');
  await backupProfile(profile, 'Notex', '3');
  const remaining = await readdir(parent);
  assert.equal(remaining.length, 2);
  assert.ok(!remaining.includes(first!));
  await backupProfile(profile, 'Notex', '4', 1);
  assert.deepEqual(await readdir(parent), remaining);
  assert.equal(await readFile(note, 'utf8'), 'after version 2');
});
