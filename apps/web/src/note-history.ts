// The notes opened in this window, in order, like a browser's history: Back
// returns to the note shown before, Forward undoes a Back. Opening a note
// after going back drops the notes ahead, as a browser does. Kept in memory
// only, per window.
export type NoteHistory = {
  readonly entries: readonly string[];
  index: number;
};

const LIMIT = 100;

export const emptyHistory: NoteHistory = { entries: [], index: -1 };

/** Records a note as shown, unless it is the one already current. */
export function visit(history: NoteHistory, id: string): NoteHistory {
  if (history.entries[history.index] === id) return history;
  const entries = [...history.entries.slice(0, history.index + 1), id].slice(
    -LIMIT,
  );
  return { entries, index: entries.length - 1 };
}

export const canGo = (history: NoteHistory, by: -1 | 1) => {
  const next = history.index + by;
  return next >= 0 && next < history.entries.length;
};

/**
 * The nearest note behind (-1) or ahead (1) that can still be opened, and the
 * history once it is current. Notes that are gone on the way are dropped.
 */
export async function step(
  history: NoteHistory,
  by: -1 | 1,
  opens: (id: string) => Promise<boolean>,
): Promise<{ id: string; history: NoteHistory } | undefined> {
  const entries = [...history.entries];
  let next = history.index + by;
  while (next >= 0 && next < entries.length) {
    const id = entries[next]!;
    if (await opens(id)) return { id, history: { entries, index: next } };
    // Behind, step down past the dropped note; ahead, the next one takes
    // its place.
    entries.splice(next, 1);
    if (by < 0) next--;
  }
  return undefined;
}
