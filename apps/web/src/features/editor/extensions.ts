import {
  type ChainedCommands,
  type Editor,
  Extension,
  InputRule,
  Node,
  wrappingInputRule,
} from '@tiptap/core';
import { BulletList, TaskItem, TaskList } from '@tiptap/extension-list';
import { TableKit } from '@tiptap/extension-table';
import type { Node as PMNode } from '@tiptap/pm/model';
import {
  Plugin,
  PluginKey,
  TextSelection,
  type Transaction,
} from '@tiptap/pm/state';
import {
  AddMarkStep,
  canSplit,
  RemoveMarkStep,
  ReplaceAroundStep,
  ReplaceStep,
} from '@tiptap/pm/transform';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';
import StarterKit from '@tiptap/starter-kit';
import { CodeBlock } from './code-blocks/code-block.js';
import { CELL_MIN_WIDTH, TableColumns } from './tables/table-columns.js';
import { CaretBelow } from './caret-below.js';
import { SelectionPaint } from './selection-paint.js';
import { selectionToText } from './markdown/markdown-serialize.js';
import { readCollapsed, saveCollapsed } from './headings/collapsed-store.js';
import { Copyable } from './copyable/copyable-mark.js';
import { watchCaretBeforeToggle } from './headings/caret-before-toggle.js';
import {
  appStyleKeys,
  formatCommands,
  formatShortcuts,
} from './toolbar/format-commands.js';
import { t } from '../../shared/i18n/i18n.js';

const inlineOnly = (tr: Transaction) =>
  tr.steps.every((step, index) => {
    if (step instanceof AddMarkStep || step instanceof RemoveMarkStep)
      return true;
    if (
      !(step instanceof ReplaceStep) ||
      step.slice.openStart ||
      step.slice.openEnd
    )
      return false;
    const from = tr.docs[index]!.resolve(step.from);
    const to = tr.docs[index]!.resolve(step.to);
    if (!from.parent.inlineContent || !from.sameParent(to)) return false;
    let inline = true;
    step.slice.content.forEach((node) => {
      inline &&= node.isInline;
    });
    return inline;
  });

const DashedList = BulletList.extend({
  addAttributes() {
    return {
      dashed: {
        default: false,
        parseHTML: (element) => element.hasAttribute('data-dashed'),
        renderHTML: ({ dashed }) => (dashed ? { 'data-dashed': '' } : {}),
      },
    };
  },
  addInputRules() {
    return [
      // "- ", "* " and "+ " all make a bulleted list; dashes are a menu
      // choice (Format > Dashed list).
      wrappingInputRule({ find: /^\s*([-*+])\s$/, type: this.type }),
    ];
  },
});

// Enter adds a line inside the same paragraph, so a list marker typed on a
// later line is not at the start of a block and the stock rules miss it.
// These rules catch "- ", "* ", "1. " and "[] " at the start of any line:
// that line becomes its own paragraph and then a list item, and Enter in the
// list continues it.
const lineListRule = (
  find: RegExp,
  wrap: (chain: ChainedCommands, match: RegExpMatchArray) => ChainedCommands,
) =>
  new InputRule({
    find,
    handler: ({ state, range, match, chain }) => {
      const $start = state.doc.resolve(range.from);
      const paragraph = $start.parent;
      if (paragraph.type.name !== 'paragraph') return null;
      const container = $start.depth > 1 ? $start.node(-1).type.name : '';
      if (container === 'listItem' || container === 'taskItem') return null;
      const lineStart =
        $start.parentOffset === 0 ||
        $start.nodeBefore?.type.name === 'hardBreak';
      let lines = false;
      paragraph.forEach((child) => {
        lines ||= child.type.name === 'hardBreak';
      });
      // A one-line paragraph is left to the stock rules.
      if (!lineStart || !lines) return null;
      wrap(
        chain().deleteRange(range).setTextSelection(range.from).isolateLines(),
        match,
      ).run();
    },
  });

const LineLists = Extension.create({
  name: 'lineLists',
  // Ahead of the list extensions' own rules.
  priority: 200,
  addInputRules() {
    return [
      lineListRule(/[ \t]*[-*+]\s$/, (chain) => chain.wrapInList('bulletList')),
      lineListRule(/[ \t]*(\d+)\.\s$/, (chain, match) =>
        chain.wrapInList('orderedList', { start: Number(match[1]) }),
      ),
      lineListRule(/[ \t]*\[([ x])?\]\s$/, (chain, match) =>
        chain
          .wrapInList('taskList')
          .updateAttributes('taskItem', { checked: match[1] === 'x' }),
      ),
    ];
  },
});

// Typing "->" makes an arrow, ➔. Backspace straight after turns it back.
// Only exactly "->": a longer dash run such as "-->" stays as typed.
// Code, inline code and Monostyled text keep the characters as typed.
const Arrows = Extension.create({
  name: 'arrows',
  addInputRules() {
    return [
      new InputRule({
        find: /(?:^|[^-])->$/,
        handler: ({ state, range }) => {
          const from = range.to - 2;
          const parent = state.doc.resolve(from).parent;
          if (parent.attrs.monostyled === true) return null;
          state.tr.insertText('➔', from, range.to);
        },
      }),
    ];
  },
});

export const NoteLink = Node.create({
  name: 'noteLink',
  inline: true,
  group: 'inline',
  atom: true,
  addAttributes() {
    return {
      noteId: { default: null },
      label: { default: t('Untitled note') },
    };
  },
  parseHTML() {
    return [
      {
        tag: 'a[data-note-id]',
        priority: 60,
        getAttrs: (element) => ({
          noteId: element.getAttribute('data-note-id'),
          label: element.textContent,
        }),
      },
    ];
  },
  renderHTML({ node }) {
    return [
      'a',
      {
        'data-note-id': node.attrs.noteId,
        href: `/app/note/${encodeURIComponent(node.attrs.noteId ?? '')}`,
      },
      node.attrs.label,
    ];
  },
});

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    monostyled: {
      /** Splits the selected lines of a paragraph into their own paragraph. */
      isolateLines: () => ReturnType;
    };
  }
}

const Monostyled = Extension.create({
  name: 'monostyled',
  priority: 110,
  addCommands() {
    return {
      // Enter breaks lines inside one paragraph, so a block style must first
      // split out the lines it applies to, or it would restyle every line.
      isolateLines:
        () =>
        ({ tr, dispatch }) => {
          const { $from, $to, from, to } = tr.selection;
          if (!$from.sameParent($to) || $from.parent.type.name !== 'paragraph')
            return true;
          const start = $from.start();
          let before = -1;
          let after = -1;
          $from.parent.forEach((child, offset) => {
            if (child.type.name !== 'hardBreak') return;
            const pos = start + offset;
            if (pos < from) before = pos;
            else if (pos >= to && after < 0) after = pos;
          });
          if (before < 0 && after < 0) return true;
          // Blank lines above the styled lines are line breaks, not a
          // paragraph: splitting them off would leave an empty paragraph
          // above a heading. They are dropped; the block's own spacing
          // keeps it apart from what is above.
          let blankAbove = before >= 0;
          if (blankAbove)
            $from.parent.nodesBetween(0, before - start + 1, (child) => {
              if (child.isInline && child.type.name !== 'hardBreak')
                blankAbove = false;
            });
          if (dispatch) {
            // The later break first, so the earlier position stays valid.
            if (after >= 0) tr.delete(after, after + 1).split(after);
            let shift = 0;
            if (blankAbove) {
              tr.delete(start, before + 1);
              shift = start - before - 1;
            } else if (before >= 0) {
              tr.delete(before, before + 1).split(before);
              shift = 1;
            }
            tr.setSelection(
              TextSelection.create(tr.doc, from + shift, to + shift),
            );
          }
          return true;
        },
    };
  },
  addGlobalAttributes() {
    return [
      {
        types: ['paragraph'],
        attributes: {
          monostyled: {
            default: false,
            parseHTML: (element) => element.hasAttribute('data-mono'),
            renderHTML: ({ monostyled }) =>
              monostyled ? { 'data-mono': '', spellcheck: 'false' } : {},
          },
        },
      },
    ];
  },
  addProseMirrorPlugins() {
    return [
      new Plugin({
        props: {
          handleDOMEvents: {
            // Copy with only a cursor in a Monostyled paragraph copies the
            // whole block, like a code block's copy button.
            copy: (view, event) => {
              const { selection } = view.state;
              const { $from } = selection;
              if (
                !selection.empty ||
                $from.parent.type.name !== 'paragraph' ||
                $from.parent.attrs.monostyled !== true ||
                !event.clipboardData
              )
                return false;
              const block = TextSelection.create(
                view.state.doc,
                $from.start(),
                $from.end(),
              );
              event.clipboardData.setData('text/plain', selectionToText(block));
              event.preventDefault();
              return true;
            },
          },
        },
      }),
    ];
  },
  addKeyboardShortcuts() {
    // Enter breaks the line inside the current paragraph, keeping its format
    // (plain or Monostyled), except in the title line. Mod-Enter starts a new plain paragraph. List
    // items keep Enter for their next item.
    const inParagraph = () => {
      const { $from, $to } = this.editor.state.selection;
      if (!$from.sameParent($to) || $from.parent.type.name !== 'paragraph')
        return false;
      // A lone ``` fence opens a code block on Enter instead.
      if (/^```[\w+#.-]*$/.test($from.parent.textContent)) return false;
      const container = $from.depth > 1 ? $from.node(-1).type.name : '';
      return container !== 'listItem' && container !== 'taskItem';
    };
    // A note's first plain paragraph is drawn as its title, so Enter there
    // must leave the block or the next line would look like a title too.
    const leaveTitleLine = () => {
      const { $from } = this.editor.state.selection;
      return (
        inParagraph() &&
        $from.depth === 1 &&
        $from.index(0) === 0 &&
        $from.parent.attrs.monostyled !== true &&
        this.editor.commands.splitBlock({ keepMarks: false })
      );
    };
    // As from the menus, a heading shortcut styles only the selected lines.
    // False lets the heading extension's own handler run next.
    const isolate = () => {
      if (inParagraph()) this.editor.commands.isolateLines();
      return false;
    };
    // The desktop app's own Cmd+number style keys, as the menus apply them.
    const style = (level: 1 | 2 | 3 | 4 | null) => () =>
      formatCommands(this.editor, () => this.editor.chain()).style(level);
    return {
      // Inline code in a Monostyled line makes the line plain first.
      'Mod-e': () =>
        this.editor.isActive('paragraph', { monostyled: true }) &&
        formatCommands(this.editor, () => this.editor.chain()).code(),
      ...(appStyleKeys && {
        'Mod-1': style(1),
        'Mod-2': style(2),
        'Mod-3': style(3),
        'Mod-4': style(4),
        'Mod-0': style(null),
      }),
      [formatShortcuts.rule]: () => this.editor.commands.setHorizontalRule(),
      'Mod-Alt-1': isolate,
      'Mod-Alt-2': isolate,
      'Mod-Alt-3': isolate,
      'Mod-Alt-4': isolate,
      Enter: () =>
        leaveTitleLine() ||
        (inParagraph() && this.editor.commands.setHardBreak()),
      'Mod-Enter': () =>
        inParagraph() &&
        this.editor
          .chain()
          .splitBlock({ keepMarks: false })
          .updateAttributes('paragraph', { monostyled: false })
          .run(),
    };
  },
});

const isSectionHeading = (node: PMNode | null): boolean =>
  node?.type.name === 'heading' && Number(node.attrs.level) >= 1;

// Every heading and subheading folds, except the note's first line (the
// title). The stored `collapsible` attribute is kept for compatibility only.
const isCollapsibleHeading = (node: PMNode | null, pos: number): boolean =>
  pos > 0 && isSectionHeading(node);

// Where a heading's section ends: before the next heading of the same or a
// higher level, or at the end of the note.
const sectionEnd = (doc: PMNode, pos: number): number => {
  const heading = doc.nodeAt(pos);
  if (!heading) return pos;
  const level = Number(heading.attrs.level);
  let end = pos + heading.nodeSize;
  for (
    let index = doc.resolve(pos).index(0) + 1;
    index < doc.childCount;
    index++
  ) {
    const node = doc.child(index);
    if (node.type.name === 'heading' && Number(node.attrs.level) <= level)
      break;
    end += node.nodeSize;
  }
  return end;
};

// A folded section ends between two top-level blocks. A change that
// replaced blocks across that end (such as one from another device) can map
// it into a block; that block is hidden already, so the end moves past it.
// Otherwise Enter on the heading would split that hidden block.
const betweenBlocks = (doc: PMNode, pos: number): number => {
  const $pos = doc.resolve(pos);
  return $pos.depth ? $pos.after(1) : pos;
};

// Enter in a title, heading or subheading continues as body text. A
// break before the first character keeps the default: it only pushes the
// heading down.
const breakToBody = (editor: Editor): boolean => {
  const { state, view } = editor;
  const { $from, $to, empty } = state.selection;
  const paragraph = state.schema.nodes.paragraph;
  if (
    !paragraph ||
    !$from.sameParent($to) ||
    $from.parent.type.name !== 'heading' ||
    (empty && !$from.parentOffset && $from.parent.content.size)
  )
    return false;
  const tr = state.tr.deleteSelection();
  const at = tr.selection.from;
  const after = [{ type: paragraph }];
  if (!canSplit(tr.doc, at, 1, after)) return false;
  tr.split(at, 1, after);
  view.dispatch(
    tr.setSelection(TextSelection.create(tr.doc, at + 2)).scrollIntoView(),
  );
  return true;
};

// A heading with no text yet (spaces count as none). Links to notes, images
// and the like have no text but are content.
const isBlankHeading = (node: PMNode | null | undefined): boolean => {
  if (node?.type.name !== 'heading' || node.textContent.trim()) return false;
  let blank = true;
  node.forEach((child) => {
    blank &&= child.isText;
  });
  return blank;
};

// A heading left with no text goes back to the blank line it was made from,
// as if it was never styled. A blank line is a line break, never an empty
// paragraph: it joins the end of the body paragraph above (not the title),
// or else the start of the one below. Returns where the blank line is.
const headingToBlankLine = (
  tr: Transaction,
  pos: number,
): number | undefined => {
  const heading = tr.doc.nodeAt(pos);
  const { hardBreak, paragraph } = tr.doc.type.schema.nodes;
  if (!heading || !isBlankHeading(heading) || !hardBreak || !paragraph) return;
  const body = (node: PMNode | null | undefined) =>
    node?.type === paragraph && node.attrs.monostyled !== true;
  const $pos = tr.doc.resolve(pos);
  const end = pos + heading.nodeSize;
  if (body($pos.nodeBefore) && !($pos.depth === 0 && $pos.index() === 1)) {
    tr.delete(pos, end).insert(pos - 1, hardBreak.create());
    return pos;
  }
  if (body(tr.doc.resolve(end).nodeAfter)) {
    tr.delete(pos, end).insert(pos + 1, hardBreak.create());
    return pos + 1;
  }
  tr.replaceWith(pos, end, paragraph.create());
  return pos + 1;
};

// Enter or Backspace on a heading line with no text undoes the heading: the
// line is a blank body line again. Enter then starts the next line below it.
const dropEmptyHeading = (editor: Editor, newLine: boolean): boolean => {
  const { state, view } = editor;
  const { $from, $to } = state.selection;
  if (!$from.sameParent($to) || !isBlankHeading($from.parent)) return false;
  if (!newLine && $from.pos !== $to.pos) return false;
  const tr = state.tr;
  const at = headingToBlankLine(tr, $from.before());
  const hardBreak = state.schema.nodes.hardBreak;
  if (at === undefined || !hardBreak) return false;
  if (newLine) tr.insert(at, hardBreak.create());
  view.dispatch(
    tr
      .setSelection(TextSelection.create(tr.doc, newLine ? at + 1 : at))
      .scrollIntoView(),
  );
  return true;
};

// Whether an edit inside a heading gave it its first text or took the last
// away, which shows or hides its chevron.
const headingTextToggled = (tr: Transaction): boolean =>
  tr.steps.some((step, index) => {
    if (!(step instanceof ReplaceStep)) return false;
    const before = tr.docs[index]!.resolve(step.from).parent;
    if (!isSectionHeading(before)) return false;
    const after = (tr.docs[index + 1] ?? tr.doc).resolve(step.from).parent;
    return isBlankHeading(before) !== isBlankHeading(after);
  });

const collapseKey = new PluginKey<DecorationSet>('collapsibleHeadings');

/**
 * The heading whose row was clicked away from its text, by position, if
 * any. The row is the heading's own block; a point inside the text's line
 * boxes (the chevron included) is a click on the text.
 */
export const headingRowAt = (
  view: EditorView,
  target: EventTarget | null,
  { clientX, clientY }: { clientX: number; clientY: number },
): number | undefined => {
  if (!(target instanceof Element) || target.closest('.heading-toggle'))
    return undefined;
  const element = target.closest('h1, h2, h3, h4, h5, h6');
  if (!element || element.parentElement !== view.dom) return undefined;
  const range = document.createRange();
  range.selectNodeContents(element);
  const onText = Array.from(range.getClientRects?.() ?? []).some(
    (rect) =>
      clientX >= rect.left - 2 &&
      clientX <= rect.right + 2 &&
      clientY >= rect.top - 2 &&
      clientY <= rect.bottom + 2,
  );
  if (onText) return undefined;
  const pos = view.posAtDOM(element, 0) - 1;
  return view.state.doc.nodeAt(pos) ? pos : undefined;
};

// Top-level blocks hidden inside collapsed sections, by position.
const hiddenBlocks = (doc: PMNode, collapsed: Map<number, number>) => {
  const hidden = new Set<number>();
  let hiddenUntil = -1;
  let hiddenLevel = Infinity;
  doc.forEach((node, pos) => {
    const level =
      node.type.name === 'heading' ? Number(node.attrs.level) : Infinity;
    if (pos < hiddenUntil && level > hiddenLevel) {
      hidden.add(pos);
      return;
    }
    hiddenUntil = -1;
    hiddenLevel = Infinity;
    const end = isCollapsibleHeading(node, pos)
      ? collapsed.get(pos)
      : undefined;
    if (end !== undefined) {
      hiddenUntil = end;
      hiddenLevel = level;
    }
  });
  return hidden;
};

// Backspace at the start of a block never reaches into a collapsed section
// above it, and never merges a collapsed heading into the line above.
// While a blank line sits above a collapsed heading, Backspace removes it, so
// the heading moves up with its hidden section; once the heading is at the
// normal spacing, Backspace does nothing. An empty line just below a collapsed
// section is removed and the caret goes to the end of that heading.
const backspaceAroundCollapsed = (
  editor: Editor,
  collapsed: Map<number, number>,
): boolean => {
  const { state, view } = editor;
  const { $from, empty } = state.selection;
  if (!empty || $from.depth < 1 || $from.parentOffset > 0) return false;
  for (let depth = $from.depth; depth > 1; depth--)
    if ($from.index(depth - 1) !== 0) return false;
  const index = $from.index(0);
  if (index === 0) return false;
  const pos = $from.before(1);
  const node = state.doc.child(index);
  const previous = state.doc.child(index - 1);
  const previousPos = pos - previous.nodeSize;
  const hidden = hiddenBlocks(state.doc, collapsed);
  if (hidden.has(previousPos)) {
    if (node.type.name === 'paragraph' && node.content.size === 0) {
      let heading = index - 1;
      let headingPos = previousPos;
      while (heading > 0 && hidden.has(headingPos)) {
        heading--;
        headingPos -= state.doc.child(heading).nodeSize;
      }
      const tr = state.tr.delete(pos, pos + node.nodeSize);
      const at = headingPos + state.doc.child(heading).nodeSize - 1;
      view.dispatch(
        tr.setSelection(TextSelection.create(tr.doc, at)).scrollIntoView(),
      );
    }
    return true;
  }
  if (!collapsed.has(pos)) return false;
  if (previous.type.name === 'paragraph' && previous.content.size === 0) {
    view.dispatch(state.tr.delete(previousPos, pos).scrollIntoView());
    return true;
  }
  if (
    previous.type.name === 'paragraph' &&
    previous.lastChild?.type.name === 'hardBreak'
  ) {
    const end = pos - 1;
    view.dispatch(
      state.tr.delete(end - previous.lastChild.nodeSize, end).scrollIntoView(),
    );
    return true;
  }
  return true;
};

const CollapsibleHeadings = Extension.create<
  { noteId: string | undefined },
  { collapsed: Map<number, number> }
>({
  name: 'collapsibleHeadings',
  // Runs before the default Enter handling.
  priority: 105,
  addOptions: () => ({ noteId: undefined }),
  addStorage: () => ({ collapsed: new Map() }),
  addGlobalAttributes() {
    return [
      {
        types: ['heading'],
        attributes: {
          collapsible: {
            default: false,
            parseHTML: (element) =>
              element.hasAttribute('data-collapsible-heading'),
            renderHTML: ({ collapsible }) =>
              collapsible === true ? { 'data-collapsible-heading': '' } : {},
          },
        },
      },
    ];
  },
  addKeyboardShortcuts() {
    const insertAfterCollapsed = ({ editor }: { editor: Editor }) => {
      const { collapsed } = this.storage;
      const { state, view } = editor;
      const { $from, $to, empty } = state.selection;
      if ($from.depth !== 1 || !$from.sameParent($to)) return false;
      const pos = $from.before(1);
      const end = collapsed.get(pos);
      if (end === undefined) return false;
      const heading = $from.parent;
      if (!empty || $from.parentOffset < heading.content.size) {
        // Break the heading itself, with its section expanded.
        collapsed.delete(pos);
        view.dispatch(state.tr.setMeta(collapseKey, true));
        return false;
      }
      const paragraph = state.schema.nodes.paragraph?.create();
      if (!paragraph) return false;
      // The new line goes after the hidden blocks, so it stays visible.
      const at = Math.max(
        pos + heading.nodeSize,
        Math.min(end, sectionEnd(state.doc, pos)),
      );
      const tr = state.tr.insert(at, paragraph);
      view.dispatch(
        tr.setSelection(TextSelection.create(tr.doc, at + 1)).scrollIntoView(),
      );
      return true;
    };
    const lineBreak = (props: { editor: Editor }) =>
      insertAfterCollapsed(props) ||
      dropEmptyHeading(props.editor, true) ||
      breakToBody(props.editor);
    return {
      Enter: lineBreak,
      Backspace: ({ editor }) =>
        backspaceAroundCollapsed(editor, this.storage.collapsed) ||
        dropEmptyHeading(editor, false),
      // Delete at the end of a collapsed heading would pull its first
      // hidden line up into the heading.
      Delete: ({ editor }) => {
        const { $from, empty } = editor.state.selection;
        return (
          empty &&
          $from.depth === 1 &&
          $from.parentOffset === $from.parent.content.size &&
          this.storage.collapsed.has($from.before(1))
        );
      },
    };
  },
  addProseMirrorPlugins() {
    // Collapsed heading positions mapped to the end of their hidden blocks.
    // Blocks inserted at that end (such as the line Enter adds) stay visible.
    const { collapsed } = this.storage;
    const { noteId } = this.options;
    // Collapsed headings are remembered per note on this device; see
    // collapsed-store.ts. Saved after toggles and structural edits.
    let unsaved = false;
    const restore = (doc: PMNode) => {
      if (!noteId) return;
      for (const pos of readCollapsed(noteId, doc))
        if (!collapsed.has(pos)) collapsed.set(pos, sectionEnd(doc, pos));
    };
    const plugin: Plugin<DecorationSet> = new Plugin({
      key: collapseKey,
      state: {
        init: (_config, state) => {
          restore(state.doc);
          return decorate(state.doc);
        },
        apply(tr, previous) {
          if (!tr.docChanged && !tr.getMeta(collapseKey)) return previous;
          if (tr.getMeta(collapseKey) || !inlineOnly(tr)) unsaved = true;
          if (tr.docChanged) {
            const entries = [...collapsed];
            collapsed.clear();
            for (const [pos, end] of entries) {
              const mapped = tr.mapping.mapResult(pos, 1);
              if (
                !mapped.deleted &&
                isCollapsibleHeading(tr.doc.nodeAt(mapped.pos), mapped.pos)
              )
                collapsed.set(
                  mapped.pos,
                  betweenBlocks(tr.doc, tr.mapping.map(end, -1)),
                );
            }
            // A change from another device can replace whole blocks; the
            // headings remembered before it are found again in the new doc.
            if (tr.getMeta('preventUpdate') && !inlineOnly(tr)) restore(tr.doc);
            // Text edits cannot change which blocks are hidden, only whether
            // a heading has text for its chevron.
            if (
              !tr.getMeta(collapseKey) &&
              inlineOnly(tr) &&
              !headingTextToggled(tr)
            )
              return previous.map(tr.mapping, tr.doc);
          }
          return decorate(tr.doc);
        },
      },
      // A heading left with no text, by moving the caret out of it, goes
      // back to the blank line it was made from. A folded one keeps its
      // hidden section, so it stays.
      appendTransaction: (transactions, oldState, newState) => {
        const { $from } = oldState.selection;
        if (
          !this.editor.isEditable ||
          !isBlankHeading($from.parent) ||
          transactions.some(
            (tr) => tr.getMeta('history$') || tr.getMeta('preventUpdate'),
          )
        )
          return null;
        let pos = $from.before();
        for (const tr of transactions) {
          const mapped = tr.mapping.mapResult(pos, 1);
          if (mapped.deleted) return null;
          pos = mapped.pos;
        }
        const heading = newState.doc.nodeAt(pos);
        const { from, to } = newState.selection;
        if (
          !isBlankHeading(heading) ||
          collapsed.has(pos) ||
          (to >= pos && from <= pos + heading!.nodeSize)
        )
          return null;
        const tr = newState.tr;
        return headingToBlankLine(tr, pos) === undefined ? null : tr;
      },
      props: {
        decorations: (state) => plugin.getState(state),
        // A double click or double tap on a heading's row away from its text
        // (the space to the right, or around it) folds or unfolds its
        // section. A single click only places the caret: the chevron is the
        // one-click way. Clicks on the text never fold.
        handleDOMEvents: {
          mousedown(view, event) {
            if (event.button !== 0 || event.shiftKey || event.detail !== 2)
              return false;
            return toggleFromRow(view, event, event);
          },
          touchstart(_view, event) {
            const touch = event.changedTouches[0];
            rowTouch = touch && { x: touch.clientX, y: touch.clientY };
            return false;
          },
          touchend(view, event) {
            const touch = event.changedTouches[0];
            const start = rowTouch;
            rowTouch = undefined;
            if (
              !touch ||
              !start ||
              Math.hypot(touch.clientX - start.x, touch.clientY - start.y) > 10
            )
              return false;
            // Only the second tap of a double tap folds.
            const now = event.timeStamp;
            const double = now - lastTap < 350;
            lastTap = double ? 0 : now;
            return double && toggleFromRow(view, event, touch);
          },
        },
      },
      view: (view) => {
        const stopWatching = watchCaretBeforeToggle(view);
        return {
          update(editorView) {
            if (!unsaved || !noteId) return;
            unsaved = false;
            saveCollapsed(noteId, editorView.state.doc, collapsed.keys());
          },
          destroy: stopWatching,
        };
      },
    });
    let rowTouch: { x: number; y: number } | undefined;
    let lastTap = 0;
    const toggleFromRow = (
      view: EditorView,
      event: Event,
      point: { clientX: number; clientY: number },
    ) => {
      const pos = headingRowAt(view, event.target, point);
      if (pos === undefined) return false;
      const node = view.state.doc.nodeAt(pos);
      if (!isCollapsibleHeading(node, pos)) return false;
      if (!collapsed.has(pos) && isBlankHeading(node)) return false;
      // No caret placement, and no on-screen keyboard on phones.
      event.preventDefault();
      if (!collapsed.delete(pos))
        collapsed.set(pos, sectionEnd(view.state.doc, pos));
      view.dispatch(view.state.tr.setMeta(collapseKey, true));
      return true;
    };
    const decorate = (doc: PMNode) => {
      const decorations: Decoration[] = [];
      let hiddenUntil = -1;
      let hiddenLevel = Infinity;
      doc.forEach((node, pos) => {
        const level =
          node.type.name === 'heading' ? Number(node.attrs.level) : Infinity;
        if (pos < hiddenUntil && level > hiddenLevel) {
          decorations.push(
            // Hidden text is not spellchecked, so Chromium cannot paint its
            // stale misspelling marks onto the visible heading line.
            Decoration.node(pos, pos + node.nodeSize, {
              class: 'heading-hidden',
              spellcheck: 'false',
            }),
          );
          return;
        }
        hiddenUntil = -1;
        hiddenLevel = Infinity;
        if (!isCollapsibleHeading(node, pos)) return;
        const end = collapsed.get(pos);
        if (end !== undefined) {
          hiddenUntil = end;
          hiddenLevel = level;
        }
        // No chevron until the heading has text, unless its section is
        // folded and the chevron is the way to open it.
        if (end === undefined && isBlankHeading(node)) return;
        // The row away from the text folds the section (headingRowAt), so it
        // shows a pointer; the text keeps the text cursor.
        decorations.push(
          Decoration.node(pos, pos + node.nodeSize, { class: 'heading-row' }),
        );
        if (node.content.size)
          decorations.push(
            Decoration.inline(pos + 1, pos + node.nodeSize - 1, {
              class: 'heading-text',
            }),
          );
        decorations.push(
          // At the end of the heading's text, so the chevron sits next to the
          // last word; positive side keeps the caret before it there and
          // carries it along as text is typed at the end.
          Decoration.widget(
            pos + node.nodeSize - 1,
            (view, getPos) => {
              const button = document.createElement('button');
              button.type = 'button';
              button.className = 'heading-toggle';
              button.contentEditable = 'false';
              const headingAt = () => {
                const at = getPos();
                return typeof at === 'number'
                  ? view.state.doc.resolve(at).before()
                  : undefined;
              };
              const start = headingAt();
              const closed = start !== undefined && collapsed.has(start);
              button.setAttribute('aria-expanded', String(!closed));
              button.setAttribute(
                'aria-label',
                closed ? t('Expand heading') : t('Collapse heading'),
              );
              const svg = document.createElementNS(
                'http://www.w3.org/2000/svg',
                'svg',
              );
              svg.setAttribute('viewBox', '0 0 24 24');
              svg.setAttribute('aria-hidden', 'true');
              const path = document.createElementNS(svg.namespaceURI, 'path');
              path.setAttribute('d', 'M9 6l6 6-6 6');
              svg.append(path);
              button.append(svg);
              const toggle = () => {
                const heading = headingAt();
                if (heading === undefined) return;
                if (!collapsed.delete(heading))
                  collapsed.set(heading, sectionEnd(view.state.doc, heading));
                view.dispatch(view.state.tr.setMeta(collapseKey, true));
              };
              button.addEventListener('mousedown', (event) =>
                event.preventDefault(),
              );
              // A tap inside the editor focuses it and raises the on-screen
              // keyboard. Cancelling touchend stops that focus (and the click
              // that would follow), so a tap toggles here instead; a touch
              // that moved was a scroll and does nothing.
              let touchX = 0;
              let touchY = 0;
              button.addEventListener(
                'touchstart',
                (event) => {
                  const touch = event.changedTouches[0];
                  if (!touch) return;
                  touchX = touch.clientX;
                  touchY = touch.clientY;
                },
                { passive: true },
              );
              button.addEventListener('touchend', (event) => {
                const touch = event.changedTouches[0];
                if (
                  !touch ||
                  Math.hypot(touch.clientX - touchX, touch.clientY - touchY) >
                    10
                )
                  return;
                event.preventDefault();
                toggle();
              });
              button.addEventListener('click', toggle);
              return button;
            },
            {
              // Not position-based, so structural edits reuse the button.
              key: `heading-toggle:${end !== undefined}`,
              side: 1,
              ignoreSelection: true,
              // The button handles its own events; ProseMirror must not turn
              // a tap on it into a caret placement in the heading.
              stopEvent: () => true,
            },
          ),
        );
      });
      return DecorationSet.create(doc, decorations);
    };
    return [plugin];
  },
});

const SortTasks = Extension.create<{ enabled: () => boolean }>({
  name: 'sortTasks',
  addOptions: () => ({ enabled: () => false }),
  addProseMirrorPlugins() {
    return [
      new Plugin({
        appendTransaction: (transactions, _old, state) => {
          if (
            !this.options.enabled() ||
            !transactions.some((tr) => tr.docChanged && !inlineOnly(tr))
          )
            return null;
          const lists = new Set<number>();
          transactions.forEach((change, index) => {
            if (!change.docChanged || inlineOnly(change)) return;
            const collect = (from: number, to: number, step: number) => {
              const rest = change.mapping.slice(step + 1);
              from = rest.map(from, -1);
              to = rest.map(to, 1);
              for (let next = index + 1; next < transactions.length; next++) {
                from = transactions[next]!.mapping.map(from, -1);
                to = transactions[next]!.mapping.map(to, 1);
              }
              const $from = state.doc.resolve(from);
              for (let depth = 1; depth <= $from.depth; depth++)
                if ($from.node(depth).type.name === 'taskList')
                  lists.add($from.before(depth));
              state.doc.nodesBetween(from, to, (node, pos) => {
                if (node.type.name === 'taskList') lists.add(pos);
              });
            };
            change.steps.forEach((step, stepIndex) => {
              step
                .getMap()
                .forEach((_a, _b, from, to) => collect(from, to, stepIndex));
              // Attribute steps can change a checkbox without moving positions.
              if ('pos' in step && typeof step.pos === 'number')
                collect(step.pos, step.pos, stepIndex);
            });
          });
          const tr = state.tr;
          for (const pos of [...lists].sort((a, b) => b - a)) {
            const node = tr.doc.nodeAt(pos);
            if (!node) continue;
            const items: { node: PMNode; from: number }[] = [];
            node.forEach((child, offset) =>
              items.push({ node: child, from: pos + 1 + offset }),
            );
            const sorted = [...items].sort(
              (a, b) =>
                Number(a.node.attrs.checked) - Number(b.node.attrs.checked),
            );
            if (items.every((item, index) => item === sorted[index])) continue;
            const selection = tr.selection;
            const remap = (position: number) => {
              let at = pos + 1;
              for (const item of sorted) {
                if (
                  position > item.from &&
                  position < item.from + item.node.nodeSize
                )
                  return at + position - item.from;
                at += item.node.nodeSize;
              }
              return position;
            };
            tr.replaceWith(
              pos + 1,
              pos + node.nodeSize - 1,
              sorted.map((item) => item.node),
            );
            tr.setSelection(
              selection.map(tr.doc, {
                map: remap,
                mapResult: (position) => ({
                  pos: remap(position),
                  deleted: false,
                  deletedBefore: false,
                  deletedAfter: false,
                  deletedAcross: false,
                }),
              }),
            );
          }
          return tr.docChanged ? tr : null;
        },
      }),
    ];
  },
});

// A typed "- text" line. "- [ ]" is a checklist, not a dash.
const dashLine = /^\s*-\s+(?!\[[ xX]?\])(?=\S)/;

// Turns the "- text" lines that start at `pos` into a bulleted list. Lines are
// split by hard breaks and may span several paragraphs; the first line that
// is not a dash ends the list and stays as body.
const dashLinesToList = (tr: Transaction, pos: number): boolean => {
  const { paragraph, bulletList, listItem } = tr.doc.type.schema.nodes;
  if (!paragraph || !bulletList || !listItem) return false;
  const $pos = tr.doc.resolve(pos);
  const items: PMNode[] = [];
  let rest: PMNode | undefined;
  let end = pos;
  for (let index = $pos.index(); index < $pos.parent.childCount; index++) {
    const block = $pos.parent.child(index);
    if (block.type !== paragraph || block.attrs.monostyled === true) break;
    // Line ranges inside the paragraph.
    const lines: { from: number; to: number }[] = [];
    let from = 0;
    block.forEach((child, offset) => {
      if (child.type.name !== 'hardBreak') return;
      lines.push({ from, to: offset });
      from = offset + child.nodeSize;
    });
    lines.push({ from, to: block.content.size });
    const found: PMNode[] = [];
    for (const line of lines) {
      const text = block.textBetween(line.from, line.to, '', '\ufffc');
      const prefix = dashLine.exec(text);
      if (!prefix) break;
      found.push(
        listItem.create(
          null,
          paragraph.create(
            null,
            block.content.cut(line.from + prefix[0].length, line.to),
          ),
        ),
      );
    }
    if (!found.length) break;
    items.push(...found);
    end += block.nodeSize;
    const next = lines[found.length];
    if (next) {
      rest = block.copy(block.content.cut(next.from));
      break;
    }
  }
  if (!items.length) return false;
  const list = bulletList.create(null, items);
  if (!$pos.parent.canReplaceWith($pos.index(), $pos.index(), bulletList))
    return false;
  tr.replaceWith(pos, end, rest ? [list, rest] : list);
  return true;
};

// Giving a line a heading style makes the typed "- text" lines directly below
// it a bulleted list. Only restyling a block counts (a ReplaceAroundStep), never
// typing, pasting, remote changes or undo.
const DashListsUnderHeadings = Extension.create({
  name: 'dashListsUnderHeadings',
  addProseMirrorPlugins() {
    return [
      new Plugin({
        appendTransaction(transactions, oldState, newState) {
          const { $to } = newState.selection;
          if ($to.parent.type.name !== 'heading') return null;
          if (
            !transactions.some(({ steps }) =>
              steps.some((step) => step instanceof ReplaceAroundStep),
            ) ||
            transactions.some(
              (tr) => tr.getMeta('history$') || tr.getMeta('preventUpdate'),
            )
          )
            return null;
          // A heading that only changed level keeps the lines below it.
          let before = $to.start();
          for (const tr of [...transactions].reverse())
            before = tr.mapping.invert().map(before);
          if (oldState.doc.resolve(before).parent.type.name === 'heading')
            return null;
          const tr = newState.tr;
          return dashLinesToList(tr, $to.after()) ? tr : null;
        },
      }),
    ];
  },
});

const KeyboardTaskItem = TaskItem.extend({
  addNodeView() {
    const render = this.parent?.();
    if (!render) return null;
    return (props) => {
      const nodeView = render(props);
      const checkbox = (nodeView.dom as HTMLElement).querySelector('input');
      checkbox?.addEventListener('keydown', (event) => {
        if (event.key !== ' ' && event.key !== 'Enter') return;
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat) checkbox.click();
      });
      return nodeView;
    };
  },
});

export const extensions = (sortTasks: () => boolean, noteId?: string) => [
  StarterKit.configure({
    codeBlock: false,
    bulletList: false,
    heading: { levels: [1, 2, 3, 4, 5, 6] },
    code: { HTMLAttributes: { spellcheck: 'false' } },
    link: { openOnClick: false },
  }),
  CodeBlock,
  Copyable,
  DashedList,
  LineLists,
  Arrows,
  Monostyled,
  CollapsibleHeadings.configure({ noteId }),
  DashListsUnderHeadings,
  SortTasks.configure({ enabled: sortTasks }),
  TaskList,
  KeyboardTaskItem.configure({
    nested: true,
    HTMLAttributes: { 'data-type': 'taskItem' },
  }),
  // Column edges can be dragged; the widths are saved on the cells.
  TableKit.configure({
    table: { resizable: true, cellMinWidth: CELL_MIN_WIDTH },
  }),
  TableColumns,
  CaretBelow,
  NoteLink,
  SelectionPaint,
];
