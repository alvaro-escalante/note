// Serialized into the renderer of the disposable smoke profile.
export const upgradeFixture = async (database, fixture, seed = false) => {
  const storage = globalThis.indexedDB;
  if (!(await storage.databases()).some(({ name }) => name === database))
    return null;
  const db = await new Promise((resolve, reject) => {
    const request = storage.open(database);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const { noteId, queuedId, opId, attachment, payload } = fixture;
  const draftKey = `notex:recover:${database}:${noteId}`;
  const body = (text) => ({
    type: 'doc',
    content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
  });
  const tx = db.transaction(
    [
      'noteSummaries',
      'noteBodies',
      'meta',
      'outbox',
      'outboxSummaries',
      'pendingAttachments',
    ],
    seed ? 'readwrite' : 'readonly',
  );
  const done = new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error);
  });
  const table = (name) => tx.objectStore(name);
  const editedAt = '2026-01-02T00:00:00.000Z';
  if (seed) {
    const operation = {
      kind: 'note',
      action: 'create',
      id: queuedId,
      opId,
      input: { body: body('Queued upgrade note'), editedAt },
    };
    const entry = { operation, opId, sealed: false, at: editedAt, order: 1 };
    table('outbox').add(entry);
    table('outboxSummaries').add({
      ...entry,
      operation: {
        ...operation,
        input: { ...operation.input, body: { type: 'doc' } },
      },
      content: {
        title: 'Queued upgrade note',
        preview: '',
        bodyText: '',
        links: [],
      },
    });
    table('meta').put({ key: 'cursor', value: '42' });
    table('pendingAttachments').add({
      id: attachment,
      noteId,
      originalName: 'upgrade.txt',
      mime: 'text/plain',
      size: payload.length,
      blob: new globalThis.Blob([payload]),
      createdAt: Date.now(),
      state: 'queued',
      acceptedBytes: 0,
    });
    globalThis.localStorage.setItem(
      draftKey,
      editedAt + JSON.stringify(body('Recovered upgrade draft')),
    );
    await done;
    db.close();
    return;
  }
  const read = (request) =>
    new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  const [notes, bodies, cursor, outbox, pending] = await Promise.all([
    read(table('noteSummaries').getAllKeys()),
    read(table('noteBodies').getAll()),
    read(table('meta').get('cursor')),
    read(table('outbox').getAll()),
    read(table('pendingAttachments').get(attachment)),
  ]);
  await done;
  db.close();
  return {
    notes,
    bodies,
    cursor: cursor?.value,
    outbox,
    draft: globalThis.localStorage.getItem(draftKey),
    blob: await pending?.blob?.text(),
    uploadState: pending?.state,
  };
};
