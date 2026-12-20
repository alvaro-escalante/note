import type { Node as PMNode } from '@tiptap/pm/model';

// Which headings of a note are collapsed, kept per device in localStorage so
// leaving a note and coming back shows it as it was left. Collapsing is a view
// choice, not an edit: it never touches the note, its sync or its history.
//
// A heading is remembered by its place among the note's foldable headings and
// a short hash of its text (never the text itself: locked notes keep their
// headings out of plain storage).

type Saved = { n: number; at: { i: number; h: string }[] };

const prefix = 'notex-collapsed:';
export const collapsedKey = (noteId: string) => prefix + noteId;

const hash = (text: string): string => {
  let value = 0x811c9dc5;
  for (let index = 0; index < text.length; index++) {
    value ^= text.charCodeAt(index);
    value = Math.imul(value, 0x01000193);
  }
  return (value >>> 0).toString(36);
};

// Top-level headings that fold, in order, with their positions.
export const foldable = (doc: PMNode): { pos: number; node: PMNode }[] => {
  const headings: { pos: number; node: PMNode }[] = [];
  doc.forEach((node, pos) => {
    if (
      pos > 0 &&
      node.type.name === 'heading' &&
      Number(node.attrs.level) >= 1
    )
      headings.push({ pos, node });
  });
  return headings;
};

export const saveCollapsed = (
  noteId: string,
  doc: PMNode,
  collapsed: Iterable<number>,
): void => {
  const closed = new Set(collapsed);
  const headings = foldable(doc);
  const at = headings.flatMap(({ pos, node }, i) =>
    closed.has(pos) ? [{ i, h: hash(node.textContent) }] : [],
  );
  try {
    if (!at.length) localStorage.removeItem(collapsedKey(noteId));
    else
      localStorage.setItem(
        collapsedKey(noteId),
        JSON.stringify({ n: headings.length, at } satisfies Saved),
      );
  } catch {
    // Storage full or unavailable: the note still works, only unremembered.
  }
};

// Positions of the remembered headings in this doc. A heading is found by its
// place and text, then by its text alone (headings added or removed above it),
// then by its place alone while the count is unchanged (its text was edited).
export const readCollapsed = (noteId: string, doc: PMNode): number[] => {
  let saved: Saved;
  try {
    const raw: unknown = JSON.parse(
      localStorage.getItem(collapsedKey(noteId)) ?? 'null',
    );
    if (!raw || typeof raw !== 'object') return [];
    const { n, at } = raw as Partial<Saved>;
    if (typeof n !== 'number' || !Array.isArray(at)) return [];
    saved = {
      n,
      at: at.filter(
        (entry): entry is Saved['at'][number] =>
          !!entry && typeof entry.i === 'number' && typeof entry.h === 'string',
      ),
    };
  } catch {
    return [];
  }
  const headings = foldable(doc).map((heading) => ({
    ...heading,
    h: hash(heading.node.textContent),
  }));
  const used = new Set<number>();
  const found: number[] = [];
  const take = (index: number) => {
    used.add(index);
    found.push(headings[index]!.pos);
  };
  const rest: Saved['at'] = [];
  for (const entry of saved.at) {
    if (headings[entry.i]?.h === entry.h && !used.has(entry.i)) take(entry.i);
    else rest.push(entry);
  }
  for (const entry of rest) {
    let best = -1;
    headings.forEach((heading, index) => {
      if (
        heading.h === entry.h &&
        !used.has(index) &&
        (best < 0 || Math.abs(index - entry.i) < Math.abs(best - entry.i))
      )
        best = index;
    });
    if (best >= 0) take(best);
    else if (
      saved.n === headings.length &&
      headings[entry.i] &&
      !used.has(entry.i)
    )
      take(entry.i);
  }
  return found;
};
