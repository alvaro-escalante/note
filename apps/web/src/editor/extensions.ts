import { Extension, Node, wrappingInputRule } from '@tiptap/core';
import { BulletList, TaskItem, TaskList } from '@tiptap/extension-list';
import { TableKit } from '@tiptap/extension-table';
import type { Node as PMNode } from '@tiptap/pm/model';
import {
  Plugin,
  PluginKey,
  TextSelection,
  type Transaction,
} from '@tiptap/pm/state';
import { AddMarkStep, RemoveMarkStep, ReplaceStep } from '@tiptap/pm/transform';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import StarterKit from '@tiptap/starter-kit';
import { CodeBlock } from './code-block.js';
import { SelectionPaint } from './selection-paint.js';
import { selectionToText } from './markdown-serialize.js';

function inlineOnly(tr: Transaction) {
  return tr.steps.every((step, index) => {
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
}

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
      wrappingInputRule({
        find: /^\s*([-])\s$/,
        type: this.type,
        getAttributes: { dashed: true },
      }),
      wrappingInputRule({ find: /^\s*([*+])\s$/, type: this.type }),
    ];
  },
});

export const NoteLink = Node.create({
  name: 'noteLink',
  inline: true,
  group: 'inline',
  atom: true,
  addAttributes() {
    return { noteId: { default: null }, label: { default: 'Untitled note' } };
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
          if (dispatch) {
            // The later break first, so the earlier position stays valid.
            if (after >= 0) tr.delete(after, after + 1).split(after);
            if (before >= 0) tr.delete(before, before + 1).split(before);
            const shift = before >= 0 ? 1 : 0;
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
    // (plain or Monostyled). Mod-Enter starts a new plain paragraph. List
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
    return {
      Enter: () => inParagraph() && this.editor.commands.setHardBreak(),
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

function isSectionHeading(node: PMNode | null): boolean {
  return node?.type.name === 'heading' && Number(node.attrs.level) >= 2;
}

// Every heading and subheading folds, except the note's first line (the
// title). The stored `collapsible` attribute is kept for compatibility only.
function isCollapsibleHeading(node: PMNode | null, pos: number): boolean {
  return pos > 0 && isSectionHeading(node);
}

// Where a heading's section ends: before the next heading of the same or a
// higher level, or at the end of the note.
function sectionEnd(doc: PMNode, pos: number): number {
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
}

const collapseKey = new PluginKey<DecorationSet>('collapsibleHeadings');

const CollapsibleHeadings = Extension.create<
  Record<string, never>,
  { collapsed: Map<number, number> }
>({
  name: 'collapsibleHeadings',
  // Runs before the default Enter handling.
  priority: 105,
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
    return {
      Enter: ({ editor }) => {
        const { collapsed } = this.storage;
        const { state, view } = editor;
        const { $from, $to, empty } = state.selection;
        if ($from.depth !== 1 || !$from.sameParent($to)) return false;
        const pos = $from.before(1);
        const end = collapsed.get(pos);
        if (end === undefined) return false;
        const heading = $from.parent;
        if (!empty || $from.parentOffset < heading.content.size) {
          // Split the heading normally with its section expanded.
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
          tr
            .setSelection(TextSelection.create(tr.doc, at + 1))
            .scrollIntoView(),
        );
        return true;
      },
    };
  },
  addProseMirrorPlugins() {
    // Collapsed heading positions mapped to the end of their hidden blocks.
    // Blocks inserted at that end (such as the line Enter adds) stay visible.
    const { collapsed } = this.storage;
    const plugin: Plugin<DecorationSet> = new Plugin({
      key: collapseKey,
      state: {
        init: (_config, state) => decorate(state.doc),
        apply(tr, previous) {
          if (!tr.docChanged && !tr.getMeta(collapseKey)) return previous;
          if (tr.docChanged) {
            const entries = [...collapsed];
            collapsed.clear();
            for (const [pos, end] of entries) {
              const mapped = tr.mapping.mapResult(pos, 1);
              if (
                !mapped.deleted &&
                isCollapsibleHeading(tr.doc.nodeAt(mapped.pos), mapped.pos)
              )
                collapsed.set(mapped.pos, tr.mapping.map(end, -1));
            }
            // Text edits cannot change which blocks are hidden.
            if (!tr.getMeta(collapseKey) && inlineOnly(tr))
              return previous.map(tr.mapping, tr.doc);
          }
          return decorate(tr.doc);
        },
      },
      props: { decorations: (state) => plugin.getState(state) },
    });
    function decorate(doc: PMNode) {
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
        decorations.push(
          Decoration.widget(
            pos + 1,
            (view, getPos) => {
              const button = document.createElement('button');
              button.type = 'button';
              button.className = 'heading-toggle';
              button.contentEditable = 'false';
              const at = getPos();
              const closed = typeof at === 'number' && collapsed.has(at - 1);
              button.setAttribute('aria-expanded', String(!closed));
              button.setAttribute(
                'aria-label',
                closed ? 'Expand heading' : 'Collapse heading',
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
              button.addEventListener('mousedown', (event) =>
                event.preventDefault(),
              );
              button.addEventListener('click', () => {
                const at = getPos();
                if (typeof at !== 'number') return;
                const heading = at - 1;
                if (!collapsed.delete(heading))
                  collapsed.set(heading, sectionEnd(view.state.doc, heading));
                view.dispatch(view.state.tr.setMeta(collapseKey, true));
              });
              return button;
            },
            {
              // Not position-based, so structural edits reuse the button.
              key: `heading-toggle:${end !== undefined}`,
              side: -1,
              ignoreSelection: true,
            },
          ),
        );
      });
      return DecorationSet.create(doc, decorations);
    }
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

export function extensions(sortTasks: () => boolean) {
  return [
    StarterKit.configure({
      codeBlock: false,
      bulletList: false,
      heading: { levels: [1, 2, 3, 4, 5, 6] },
      code: { HTMLAttributes: { spellcheck: 'false' } },
      link: { openOnClick: false },
    }),
    CodeBlock,
    DashedList,
    Monostyled,
    CollapsibleHeadings,
    SortTasks.configure({ enabled: sortTasks }),
    TaskList,
    KeyboardTaskItem.configure({
      nested: true,
      HTMLAttributes: { 'data-type': 'taskItem' },
    }),
    TableKit,
    NoteLink,
    SelectionPaint,
  ];
}
