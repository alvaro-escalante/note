import { Extension } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { type EditorState, Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';
import type { SpellChecker } from './checker.js';
import { candidates, OBJECT } from './words.js';

// Spell checking as decorations. The keystroke path only maps decorations and
// records which ranges changed; words are checked later, a slice at a time,
// against the checker's cache and its worker.

type Range = { from: number; to: number };
type SpellState = {
  /** Every flagged word. */
  decorations: DecorationSet;
  /** The flags drawn: only those near the viewport, once it is known. */
  shown: DecorationSet;
  window: Range | null;
  /** Ranges not checked since they last changed. */
  dirty: Range[];
  /** The word left unchecked because the caret was in it. */
  caret: Range | null;
};
type Meta =
  | {
      type: 'results';
      checked: Range[];
      decorations: Decoration[];
      caret?: Range | null;
      window?: Range;
    }
  | { type: 'window'; window: Range }
  | { type: 'clear' }
  | { type: 'recheck' };
type Flag = { spelling: true; word: string };

export const spellingKey = new PluginKey<SpellState>('spelling');
export const SPELL_DEBOUNCE_MS = 400;
const SLICE_MS = 8;
const FLAG_RENDER_MS = 16;

export const noteChecksSpelling = (doc: PMNode) =>
  doc.attrs.spellcheck !== false;

/** The note body as stored: the per-note setting only when it is off. */
export const bodyJSON = (doc: PMNode) => {
  const json = doc.toJSON() as { attrs?: Record<string, unknown> };
  if (json.attrs) {
    const { spellcheck, ...rest } = json.attrs;
    json.attrs = spellcheck === false ? { ...rest, spellcheck } : rest;
    if (!Object.keys(json.attrs).length) delete json.attrs;
  }
  return json;
};

/** The flagged word at `pos`, if any. */
export const misspellingAt = (state: EditorState, pos: number) => {
  const found = spellingKey
    .getState(state)
    ?.decorations.find(pos, pos, (spec) => (spec as Flag).spelling);
  const flag = found?.[0];
  return flag
    ? { from: flag.from, to: flag.to, word: (flag.spec as Flag).word }
    : undefined;
};

const checkable = (node: PMNode) =>
  node.isTextblock &&
  !node.type.spec.code &&
  !(node.type.name === 'paragraph' && node.attrs.monostyled === true);

/** Block text with one character per position; non-prose is OBJECT. */
const blockText = (block: PMNode) => {
  let text = '';
  block.forEach((child) => {
    if (child.isText)
      text += child.marks.some((mark) => mark.type.spec.code)
        ? OBJECT.repeat(child.nodeSize)
        : child.text;
    else
      text += (child.type.name === 'hardBreak' ? '\n' : OBJECT).repeat(
        child.nodeSize,
      );
  });
  return text;
};

const merge = (ranges: Range[]) => {
  const sorted = [...ranges].sort((a, b) => a.from - b.from);
  const merged: Range[] = [];
  for (const range of sorted) {
    const last = merged.at(-1);
    if (last && range.from <= last.to) last.to = Math.max(last.to, range.to);
    else merged.push({ ...range });
  }
  return merged;
};

const subtract = (ranges: Range[], removed: Range[]) => {
  let rest = ranges;
  for (const cut of removed)
    rest = rest.flatMap((range) =>
      cut.to <= range.from || cut.from >= range.to
        ? [range]
        : [
            ...(range.from < cut.from
              ? [{ from: range.from, to: cut.from }]
              : []),
            ...(cut.to < range.to ? [{ from: cut.to, to: range.to }] : []),
          ],
    );
  return rest;
};

// Each underline is a DOM element the browser restyles on every keystroke,
// so only those within a few screens of the viewport are drawn.
const around = (visible: Range, size: number): Range => {
  const margin = 2 * (visible.to - visible.from) + 500;
  return {
    from: Math.max(0, visible.from - margin),
    to: Math.min(size, visible.to + margin),
  };
};
const within = (inner: Range, outer: Range | null) =>
  !!outer && inner.from >= outer.from && inner.to <= outer.to;
const shownFlags = (
  doc: PMNode,
  decorations: DecorationSet,
  window: Range | null,
) => {
  return window
    ? DecorationSet.create(doc, decorations.find(window.from, window.to))
    : decorations;
};

const caretIn = (state: EditorState, range: Range) =>
  state.selection.empty &&
  state.selection.head >= range.from &&
  state.selection.head <= range.to;

const visibleRange = (view: EditorView): Range | undefined => {
  try {
    const rect = view.dom.getBoundingClientRect();
    const top = Math.max(rect.top, 0) + 1;
    const bottom = Math.min(rect.bottom, window.innerHeight) - 1;
    if (bottom <= top) return undefined;
    const left = rect.left + Math.min(rect.width / 2, 40);
    const from = view.posAtCoords({ left, top })?.pos;
    const to = view.posAtCoords({ left, top: bottom })?.pos;
    return from === undefined || to === undefined ? undefined : { from, to };
  } catch {
    return undefined;
  }
};

const idle = () =>
  new Promise<void>((resolve) =>
    'requestIdleCallback' in window
      ? requestIdleCallback(() => resolve(), { timeout: 250 })
      : setTimeout(resolve, 0),
  );

const spellingPlugin = (checker: SpellChecker) => {
  const active = (state: EditorState) =>
    checker.enabled && noteChecksSpelling(state.doc);
  return new Plugin<SpellState>({
    key: spellingKey,
    state: {
      init: (_, state) => ({
        decorations: DecorationSet.empty,
        shown: DecorationSet.empty,
        window: null,
        dirty: [{ from: 0, to: state.doc.content.size }],
        caret: null,
      }),
      apply(tr, prev, _old, state) {
        const meta = tr.getMeta(spellingKey) as Meta | undefined;
        if (meta?.type === 'clear')
          return {
            decorations: DecorationSet.empty,
            shown: DecorationSet.empty,
            window: prev.window,
            dirty: [],
            caret: null,
          };
        if (meta?.type === 'window')
          return {
            ...prev,
            window: meta.window,
            shown: shownFlags(state.doc, prev.decorations, meta.window),
          };
        if (meta?.type === 'recheck') {
          // Words now accepted lose their underline at once.
          const decorations = prev.decorations.remove(
            prev.decorations.find(
              undefined,
              undefined,
              (spec) => checker.known((spec as Flag).word) === true,
            ),
          );
          return {
            decorations,
            shown: shownFlags(state.doc, decorations, prev.window),
            window: prev.window,
            dirty: [{ from: 0, to: state.doc.content.size }],
            caret: null,
          };
        }
        if (meta?.type === 'results') {
          let decorations = prev.decorations;
          for (const { from, to } of meta.checked)
            decorations = decorations.remove(decorations.find(from, to));
          decorations = decorations.add(state.doc, meta.decorations);
          const window = meta.window ?? prev.window;
          return {
            decorations,
            shown: shownFlags(state.doc, decorations, window),
            window,
            dirty: subtract(prev.dirty, meta.checked),
            caret: meta.caret === undefined ? prev.caret : meta.caret,
          };
        }
        if (!tr.docChanged) return prev;
        const changed: Range[] = [];
        tr.mapping.maps.forEach((map, index) => {
          const rest = tr.mapping.slice(index + 1);
          map.forEach((_from, _to, from, to) =>
            changed.push({ from: rest.map(from, -1), to: rest.map(to, 1) }),
          );
        });
        // An edited word loses its underline until it is checked again.
        const update = (set: DecorationSet) => {
          let next = set.map(tr.mapping, tr.doc);
          for (const { from, to } of changed)
            next = next.remove(next.find(from, to));
          return next;
        };
        const decorations = update(prev.decorations);
        const shown =
          prev.shown === prev.decorations ? decorations : update(prev.shown);
        const map = ({ from, to }: Range) => ({
          from: tr.mapping.map(from, -1),
          to: tr.mapping.map(to, 1),
        });
        // The caret word goes when its text is replaced (say, by new content).
        const caretFrom =
          prev.caret && tr.mapping.mapResult(prev.caret.from, -1);
        const caretTo = prev.caret && tr.mapping.mapResult(prev.caret.to, 1);
        return {
          decorations,
          shown,
          window: prev.window && map(prev.window),
          dirty: merge([...prev.dirty.map(map), ...changed]),
          caret:
            caretFrom && caretTo && !(caretFrom.deleted && caretTo.deleted)
              ? { from: caretFrom.pos, to: caretTo.pos }
              : null,
        };
      },
    },
    props: {
      decorations: (state) => spellingKey.getState(state)?.shown,
      // The browser's own checker would flag words a second time.
      attributes: { spellcheck: 'false' },
    },
    view(view) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      let run = 0;
      let wasActive = active(view.state);
      // Underlines per slice, tuned from how long the last ones took.
      let flagBudget = 30;
      const send = (meta: Meta) =>
        view.dispatch(
          view.state.tr
            .setMeta(spellingKey, meta)
            .setMeta('addToHistory', false),
        );
      const schedule = (delay: number) => {
        clearTimeout(timer);
        timer = setTimeout(() => void check(), delay);
      };
      const refresh = () => {
        run++;
        wasActive = active(view.state);
        send(wasActive ? { type: 'recheck' } : { type: 'clear' });
        if (wasActive) schedule(0);
      };
      const unsubscribe = checker.subscribe(refresh);
      // Draw the underlines near wherever the note is scrolled to.
      let scrollTimer: ReturnType<typeof setTimeout> | undefined;
      const onScroll = () => {
        if (scrollTimer) return;
        scrollTimer = setTimeout(() => {
          scrollTimer = undefined;
          if (view.isDestroyed || !active(view.state)) return;
          const visible = visibleRange(view);
          const { window } = spellingKey.getState(view.state)!;
          if (visible && !within(visible, window))
            send({
              type: 'window',
              window: around(visible, view.state.doc.content.size),
            });
        }, 100);
      };
      document.addEventListener('scroll', onScroll, {
        capture: true,
        passive: true,
      });
      addEventListener('resize', onScroll, { passive: true });

      const check = async () => {
        const id = ++run;
        if (!active(view.state)) return;
        if (view.composing) return schedule(200);
        while (id === run) {
          const state = view.state;
          const { dirty, caret } = spellingKey.getState(state)!;
          const ranges = merge(
            caret && !caretIn(state, caret) ? [...dirty, caret] : dirty,
          );
          if (!ranges.length) return;
          const blocks: { node: PMNode; pos: number }[] = [];
          for (const { from, to } of ranges)
            state.doc.nodesBetween(
              Math.max(0, from - 1),
              Math.min(state.doc.content.size, to + 1),
              (node, pos) => {
                if (!node.isTextblock) return true;
                if (checkable(node)) blocks.push({ node, pos });
                return false;
              },
            );
          const unique = [
            ...new Map(blocks.map((block) => [block.pos, block])).values(),
          ];
          const visible = visibleRange(view);
          const window = visible && around(visible, state.doc.content.size);
          if (visible) {
            const inView = ({ node, pos }: (typeof unique)[number]) =>
              pos + node.nodeSize >= visible.from && pos <= visible.to;
            unique.sort((a, b) => Number(inView(b)) - Number(inView(a)));
          }
          // Take what fits in one slice of main-thread time.
          const started = performance.now();
          const slice: {
            node: PMNode;
            pos: number;
            tokens: ReturnType<typeof candidates>;
          }[] = [];
          for (const block of unique) {
            slice.push({ ...block, tokens: candidates(blockText(block.node)) });
            if (performance.now() - started > SLICE_MS) break;
          }
          const words = slice.flatMap(({ tokens }) =>
            tokens.map(({ word }) => word),
          );
          if (words.some((word) => checker.known(word) === undefined)) {
            await checker.request(words);
            if (id !== run || view.isDestroyed) return;
            // An edit since then reschedules a check of its own.
            if (view.state.doc !== state.doc) return;
          }
          const head = state.selection.empty ? state.selection.head : -1;
          // A caret word that is checked now is no longer pending.
          let nextCaret: Range | null | undefined =
            caret && !caretIn(state, caret) ? null : undefined;
          const decorations: Decoration[] = [];
          // Rendering underlines is the costly part: stop at the budget and
          // leave the remaining blocks for the next slice.
          let taken = 0;
          for (const { node, pos, tokens } of slice) {
            if (taken && decorations.length >= flagBudget) break;
            taken++;
            const start = pos + 1;
            if (head >= start && head <= pos + node.nodeSize - 1)
              nextCaret = null;
            for (const token of tokens) {
              const from = start + token.from;
              const to = start + token.to;
              if (head >= from && head <= to) {
                // Never flag the word being typed.
                nextCaret = { from, to };
                continue;
              }
              if (checker.known(token.word) === false)
                decorations.push(
                  Decoration.inline(from, to, { class: 'spelling-error' }, {
                    spelling: true,
                    word: token.word,
                  } satisfies Flag),
                );
            }
          }
          slice.length = taken;
          const done = slice.length === unique.length;
          const spans = slice.map(({ node, pos }) => ({
            from: pos,
            to: pos + node.nodeSize,
          }));
          const sent = performance.now();
          send({
            type: 'results',
            checked: done ? merge([...ranges, ...spans]) : spans,
            decorations,
            caret: nextCaret,
            window,
          });
          if (decorations.length > 10) {
            const perFlag = (performance.now() - sent) / decorations.length;
            flagBudget = Math.min(
              500,
              Math.floor(flagBudget * 1.5),
              Math.max(20, Math.floor(FLAG_RENDER_MS / perFlag)),
            );
          }
          if (done) return;
          await idle();
        }
      };

      if (wasActive) schedule(SPELL_DEBOUNCE_MS);
      return {
        update(view, previous) {
          const isActive = active(view.state);
          if (isActive !== wasActive) {
            // Not from inside an update: dispatch on the next task.
            setTimeout(() => {
              if (!view.isDestroyed && active(view.state) !== wasActive)
                refresh();
            });
            return;
          }
          if (!isActive) return;
          if (view.state.doc !== previous.doc) {
            run++;
            schedule(SPELL_DEBOUNCE_MS);
            return;
          }
          const { caret } = spellingKey.getState(view.state)!;
          if (caret && !caretIn(view.state, caret)) schedule(SPELL_DEBOUNCE_MS);
        },
        destroy() {
          clearTimeout(timer);
          clearTimeout(scrollTimer);
          document.removeEventListener('scroll', onScroll, { capture: true });
          removeEventListener('resize', onScroll);
          run++;
          unsubscribe();
        },
      };
    },
  });
};

export const Spelling = Extension.create<{ checker: SpellChecker | null }>({
  name: 'spelling',
  addOptions: () => ({ checker: null }),
  addGlobalAttributes() {
    return [
      {
        types: ['doc'],
        attributes: { spellcheck: { default: true, rendered: false } },
      },
    ];
  },
  addProseMirrorPlugins() {
    return this.options.checker ? [spellingPlugin(this.options.checker)] : [];
  },
});
