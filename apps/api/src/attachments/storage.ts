import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import {
  mkdir,
  readFile,
  readdir,
  rename,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { join } from 'node:path';
import { eq, sql } from 'drizzle-orm';
import { write, type Db, type Tx } from '../database/db.js';
import { HttpError } from '../server/http.js';
import { attachments, notes } from '../database/schema.js';

export const uploadLifetimeMs = 24 * 60 * 60 * 1000;
export const uuidPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const shaPattern = /^[0-9a-f]{64}$/;
const safeTypes = new Map([
  [
    'image/png',
    (b: Buffer) =>
      b.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')),
  ],
  [
    'image/jpeg',
    (b: Buffer) => b.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex')),
  ],
  ['image/gif', (b: Buffer) => /^GIF8[79]a/.test(b.toString('latin1'))],
  [
    'image/webp',
    (b: Buffer) =>
      b.length >= 12 &&
      b.toString('latin1', 0, 4) === 'RIFF' &&
      b.toString('latin1', 8, 12) === 'WEBP',
  ],
  [
    'image/avif',
    (b: Buffer) => b.length >= 16 && b.toString('latin1', 4, 12) === 'ftypavif',
  ],
  ['application/pdf', (b: Buffer) => /^%PDF-\d\.\d/.test(b.toString('latin1'))],
]);
export const isInlineType = (mime: string) => safeTypes.has(mime);

export interface Upload {
  id: string;
  noteId: string;
  owner: string;
  originalName: string;
  mime: string;
  size: number;
  expires: number;
}

export const storage = (directory: string) => {
  const pending = join(directory, 'pending');
  const blobs = join(directory, 'blobs');
  return {
    pending,
    blobs,
    metadata: (id: string) => join(pending, `${id}.json`),
    payload: (id: string) => join(pending, `${id}.part`),
    blob: (sha: string) => {
      if (!shaPattern.test(sha))
        throw new Error('Invalid stored attachment hash');
      return join(blobs, sha);
    },
    prepare: () =>
      Promise.all([
        mkdir(pending, { recursive: true, mode: 0o700 }),
        mkdir(blobs, { recursive: true, mode: 0o700 }),
      ]),
  };
};
export type Storage = ReturnType<typeof storage>;
export const missing = (error: unknown) =>
  error instanceof Error && 'code' in error && error.code === 'ENOENT';

export const readUpload = async (store: Storage, id: string) => {
  try {
    return JSON.parse(await readFile(store.metadata(id), 'utf8')) as Upload;
  } catch (error) {
    if (missing(error)) return undefined;
    throw error;
  }
};

export const saveUpload = async (store: Storage, upload: Upload) => {
  const staging = join(store.pending, `${upload.id}.${randomUUID()}.new`);
  try {
    await writeFile(staging, JSON.stringify(upload), {
      flag: 'wx',
      mode: 0o600,
      flush: true,
    });
    await rename(staging, store.metadata(upload.id));
  } finally {
    await rm(staging, { force: true });
  }
};

export const removeUpload = async (store: Storage, id: string) => {
  await rm(store.metadata(id), { force: true });
  await rm(store.payload(id), { force: true });
};

// Keep transfer I/O out of the global sequence lock, while serializing each upload across API workers.
export const withUploadLock = <T>(
  db: Db,
  id: string,
  run: (tx: Tx) => Promise<T>,
) => {
  return db.transaction(async (tx) => {
    const [result] = await tx.execute<{ locked: boolean }>(
      sql`select pg_try_advisory_xact_lock(230413, hashtext(${id})) as locked`,
    );
    if (!result?.locked) throw new HttpError(423, 'Upload is busy');
    return run(tx);
  });
};

export const hashPayload = async (path: string, declaredMime: string) => {
  const hash = createHash('sha256');
  let head = Buffer.alloc(0);
  for await (const chunk of createReadStream(path) as AsyncIterable<Buffer>) {
    hash.update(chunk);
    if (head.length < 16)
      head = Buffer.concat([head, chunk.subarray(0, 16 - head.length)]);
  }
  const check = safeTypes.get(declaredMime);
  const mime =
    check && !check(head) ? 'application/octet-stream' : declaredMime;
  return { sha256: hash.digest('hex'), mime };
};

export const availableNote = async (db: Db | Tx, id: string) => {
  const [note] = await db
    .select({ deletedAt: notes.deletedAt })
    .from(notes)
    .where(eq(notes.id, id));
  if (!note) throw new HttpError(404, 'Note not found');
  if (note.deletedAt) throw new HttpError(409, 'Note is in trash');
};

export const sweepUploads = async (db: Db, store: Storage, now: Date) => {
  const paths = await readdir(store.pending);
  const ids = new Map<string, string[]>();
  for (const path of paths) {
    const id = path.split('.')[0]!;
    if (!uuidPattern.test(id)) continue;
    if (!ids.has(id)) ids.set(id, []);
    if (path.endsWith('.new')) ids.get(id)!.push(path);
  }
  for (const [id, staging] of ids) {
    try {
      await withUploadLock(db, id, async (tx) => {
        const upload = await readUpload(store, id);
        const [note] = upload
          ? await tx
              .select({ id: notes.id })
              .from(notes)
              .where(eq(notes.id, upload.noteId))
          : [];
        const [complete] = await tx
          .select({ id: attachments.id })
          .from(attachments)
          .where(eq(attachments.id, id));
        if (!upload || upload.expires <= now.getTime() || !note || complete)
          await removeUpload(store, id);
        for (const path of staging)
          await rm(join(store.pending, path), { force: true });
      });
    } catch (error) {
      if (!(error instanceof HttpError && error.statusCode === 423))
        throw error;
    }
  }
};

export const sweepBlobs = async (
  db: Db,
  store: Storage,
  now: Date,
  retired: string[],
) => {
  const candidates = new Set(retired);
  for (const sha of await readdir(store.blobs)) {
    if (!shaPattern.test(sha)) continue;
    try {
      if (
        (await stat(store.blob(sha))).mtimeMs <=
        now.getTime() - uploadLifetimeMs
      )
        candidates.add(sha);
    } catch (error) {
      if (!missing(error)) throw error;
    }
  }
  // Blob publication uses the same lock. Check references after commit, so a failed
  // purge cannot leave a live note pointing at deleted bytes.
  for (const sha of candidates) {
    await write(db, async (tx) => {
      const [reference] = await tx
        .select({ id: attachments.id })
        .from(attachments)
        .where(eq(attachments.sha256, sha))
        .limit(1);
      if (!reference) await rm(store.blob(sha), { force: true });
    });
  }
};
