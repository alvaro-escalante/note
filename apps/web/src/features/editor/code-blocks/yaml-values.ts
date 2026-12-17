// The YAML grammar gives every unquoted value the same tag, so strings,
// numbers and booleans look alike. This colours them apart with whichever
// highlight style is active.
import { highlightingFor, syntaxTree } from '@codemirror/language';
import type { Range } from '@codemirror/state';
import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
} from '@codemirror/view';
import { NodeProp, type Tree } from '@lezer/common';
import { type Tag, tags } from '@lezer/highlight';

const keyword = /^(?:true|True|TRUE|false|False|FALSE|null|Null|NULL|~)$/;
// Numbers, and dates with an optional time.
const numeric = [
  /^[-+]?\d+(?:\.\d+)?(?:e[-+]?\d+)?$/i,
  /^0x[\da-f]+$/i,
  /^\d{4}-\d\d-\d\d(?:[T ][\d:.]+(?:Z|[-+][\d:]+)?)?$/,
];

export const valueTag = (value: string): Tag => {
  if (keyword.test(value)) return tags.bool;
  return numeric.some((pattern) => pattern.test(value))
    ? tags.number
    : tags.string;
};

type Span = { from: number; to: number };

// Every YAML value in the tree, keys aside (they have their own colour).
// Fenced code is an overlay, which `iterate` skips, so it is walked by hand.
export const valueSpans = (
  tree: Tree,
  { from, to }: Span,
  offset = 0,
): Span[] => {
  const spans: Span[] = [];
  tree.iterate({
    from: from - offset,
    to: to - offset,
    enter: (node) => {
      if (node.name === 'Literal' && node.node.parent?.name !== 'Key')
        spans.push({ from: node.from + offset, to: node.to + offset });
      const mounted = node.node.tree?.prop(NodeProp.mounted);
      const start = mounted?.overlay?.[0]?.from;
      if (mounted && start !== undefined)
        spans.push(
          ...valueSpans(mounted.tree, { from, to }, offset + node.from + start),
        );
    },
  });
  return spans;
};

const decorate = (view: EditorView): DecorationSet => {
  const { state } = view;
  const marks: Range<Decoration>[] = [];
  for (const visible of view.visibleRanges)
    for (const { from, to } of valueSpans(syntaxTree(state), visible)) {
      const tag = valueTag(state.sliceDoc(from, to));
      const className = highlightingFor(state, [tag]);
      if (className)
        marks.push(Decoration.mark({ class: className }).range(from, to));
    }
  return Decoration.set(marks, true);
};

export const yamlValues = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;

    constructor(view: EditorView) {
      this.decorations = decorate(view);
    }

    update(update: ViewUpdate) {
      // A theme change or more of the text being parsed also repaints.
      if (
        update.docChanged ||
        update.viewportChanged ||
        update.transactions.some((tr) => tr.reconfigured) ||
        syntaxTree(update.startState) !== syntaxTree(update.state)
      )
        this.decorations = decorate(update.view);
    }
  },
  { decorations: (plugin) => plugin.decorations },
);
