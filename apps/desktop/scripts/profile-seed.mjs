// Passed as a function to CDP, in a disposable browser profile only.
export const seedProfile = async (database, count = 1000) => {
  const db = await new Promise((resolve, reject) => {
    const request = globalThis.indexedDB.open(database);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const text = (text) => ({ type: 'text', text });
  const paragraph = (value) => ({ type: 'paragraph', content: [text(value)] });
  const prose =
    'Morning light crossed the kitchen while we reviewed the trail map and packed a notebook for the walk.';
  const split = db.objectStoreNames.contains('noteSummaries');
  const tx = db.transaction(
    split ? ['noteSummaries', 'noteBodies', 'noteSearch'] : ['entities'],
    'readwrite',
  );
  const done = new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error);
  });
  const ids = [];
  for (let i = 0; i < count; i++) {
    const id = globalThis.crypto.randomUUID();
    ids.push(id);
    const title =
      [
        'Profile empty',
        'Profile page',
        'Profile 20k',
        'Profile code and tasks',
      ][i] ?? `Profile note ${i}`;
    const editedAt = new Date(Date.UTC(2025, 0, 1) - i * 1000).toISOString();
    let content = [paragraph(title)];
    if (i === 0) content = [{ type: 'paragraph' }];
    if (i === 1)
      content.push(...Array.from({ length: 12 }, () => paragraph(prose)));
    if (i === 2 || (i >= 4 && i < 23)) {
      const count = i === 2 ? 200 : 100 + i * 4;
      for (let j = 0; j < count; j++) {
        if (j % 10 === 0)
          content.push({
            type: 'heading',
            attrs: { level: 2 },
            content: [text(`Section ${j / 10 + 1}`)],
          });
        content.push({
          type: 'paragraph',
          content: [
            text((prose + ' ').repeat(5)),
            { ...text('Keep this for later.'), marks: [{ type: 'bold' }] },
          ],
        });
      }
    }
    if (i === 3)
      content.push(
        {
          type: 'codeBlock',
          attrs: { language: 'javascript' },
          content: [text('const example = 42;\nconsole.log(example);')],
        },
        {
          type: 'taskList',
          content: [true, false].map((checked) => ({
            type: 'taskItem',
            attrs: { checked },
            content: [paragraph('Pack a notebook')],
          })),
        },
      );
    const bodyText = content
      .flatMap(({ content }) => content?.map(({ text }) => text ?? '') ?? [])
      .join('\n');
    const entity = {
      key: `note:${id}`,
      change: {
        kind: 'note',
        row: {
          id,
          body: { type: 'doc', content },
          editedAt,
          createdAt: editedAt,
          updatedAt: editedAt,
          deletedAt: null,
          folderId: null,
          pinned: false,
          title: i === 0 ? '' : title,
          preview: bodyText.slice(0, 140),
          bodyText,
          bodyHash: '',
          version: 1,
          serverSeq: String(i + 1),
          tagIds: [],
        },
      },
    };
    if (split) {
      const { body, bodyText, ...summary } = entity.change.row;
      tx.objectStore('noteSummaries').add(summary);
      tx.objectStore('noteBodies').add({ id, body });
      tx.objectStore('noteSearch').add({ id, bodyText, links: [] });
    } else tx.objectStore('entities').add(entity);
  }
  await done;
  db.close();
  return ids;
};
