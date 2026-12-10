// The notes and lists opened in this window, in order, like a browser's
// history: Back returns to the one shown before, Forward undoes a Back.
// Opening another after going back drops the ones ahead, as a browser does.
// Each entry keeps the column it was opened from (folder, Notes | Lists), so
// going back shows it selected there again. Kept in memory only, per window.
export type HistoryEntry<C = unknown> = {
  readonly kind: 'note' | 'list';
  readonly id: string;
  readonly column: C;
};

export type NoteHistory<C = unknown> = {
  readonly entries: readonly HistoryEntry<C>[];
  index: number;
};

const LIMIT = 100;

export const emptyHistory: NoteHistory<never> = { entries: [], index: -1 };

const same = (a: HistoryEntry | undefined, b: HistoryEntry) =>
  a?.kind === b.kind && a.id === b.id;

/** Records a note or list as shown, unless it is the one already current. */
export const visit = <C>(
  history: NoteHistory<C>,
  entry: HistoryEntry<C>,
): NoteHistory<C> => {
  if (same(history.entries[history.index], entry)) return history;
  const entries = [...history.entries.slice(0, history.index + 1), entry].slice(
    -LIMIT,
  );
  return { entries, index: entries.length - 1 };
};

export const canGo = (history: NoteHistory, by: -1 | 1) => {
  const next = history.index + by;
  return next >= 0 && next < history.entries.length;
};

/**
 * The nearest entry behind (-1) or ahead (1) that can still be opened, and
 * the history once it is current. Entries that are gone on the way are
 * dropped.
 */
export const step = async <C>(
  history: NoteHistory<C>,
  by: -1 | 1,
  opens: (entry: HistoryEntry<C>) => Promise<boolean>,
): Promise<{ entry: HistoryEntry<C>; history: NoteHistory<C> } | undefined> => {
  const entries = [...history.entries];
  let next = history.index + by;
  while (next >= 0 && next < entries.length) {
    const entry = entries[next]!;
    if (await opens(entry)) return { entry, history: { entries, index: next } };
    // Behind, step down past the dropped entry; ahead, the next one takes
    // its place.
    entries.splice(next, 1);
    if (by < 0) next--;
  }
  return undefined;
};
