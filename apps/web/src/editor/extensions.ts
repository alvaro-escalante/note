import { Extension, Node, wrappingInputRule } from '@tiptap/core';
import { BulletList, TaskItem, TaskList } from '@tiptap/extension-list';
import { TableKit } from '@tiptap/extension-table';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, type Transaction } from '@tiptap/pm/state';
import { AddMarkStep, RemoveMarkStep, ReplaceStep } from '@tiptap/pm/transform';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import StarterKit from '@tiptap/starter-kit';
import { CodeBlock } from './code-block.js';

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

const Monostyled = Extension.create({
  name: 'monostyled',
  priority: 110,
  addGlobalAttributes() {
    return [
      {
        types: ['paragraph'],
        attributes: {
          monostyled: {
            default: false,
            parseHTML: (element) => element.hasAttribute('data-mono'),
            renderHTML: ({ monostyled }) =>
              monostyled ? { 'data-mono': '' } : {},
          },
        },
      },
    ];
  },
  addKeyboardShortcuts() {
    const isMonostyledParagraph = () => {
      const { $from, $to } = this.editor.state.selection;
      return (
        $from.sameParent($to) &&
        $from.parent.type.name === 'paragraph' &&
        $from.parent.attrs.monostyled === true
      );
    };
    return {
      Enter: () =>
        isMonostyledParagraph() && this.editor.commands.setHardBreak(),
      'Mod-Enter': () =>
        isMonostyledParagraph() &&
        this.editor
          .chain()
          .splitBlock({ keepMarks: false })
          .updateAttributes('paragraph', { monostyled: false })
          .run(),
    };
  },
});

function isSectionHeading(node: PMNode | null): boolean {
  return (
    node?.type.name === 'heading' &&
    (node.attrs.level === 2 || node.attrs.level === 3)
  );
}

// Every heading and subheading folds, except the note's first line (the
// title). The stored `collapsible` attribute is kept for compatibility only.
function isCollapsibleHeading(node: PMNode | null, pos: number): boolean {
  return pos > 0 && isSectionHeading(node);
}

const CollapsibleHeadings = Extension.create({
  name: 'collapsibleHeadings',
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
  addProseMirrorPlugins() {
    const collapsed = new Set<number>();
    const plugin: Plugin<DecorationSet> = new Plugin({
      state: {
        init: (_config, state) => decorate(state.doc),
        apply(tr, previous) {
          if (!tr.docChanged && !tr.getMeta(plugin)) return previous;
          if (tr.docChanged) {
            const collapsedPositions = [...collapsed];
            collapsed.clear();
            for (const pos of collapsedPositions) {
              const mapped = tr.mapping.mapResult(pos, 1);
              if (
                !mapped.deleted &&
                isCollapsibleHeading(tr.doc.nodeAt(mapped.pos), mapped.pos)
              )
                collapsed.add(mapped.pos);
            }
            if (!tr.getMeta(plugin) && inlineOnly(tr))
              return previous.map(tr.mapping, tr.doc);
          }
          return decorate(tr.doc);
        },
      },
      props: { decorations: (state) => plugin.getState(state) },
    });
    function decorate(doc: PMNode) {
      const decorations: Decoration[] = [];
      let hiddenLevel = Infinity;
      doc.forEach((node, pos) => {
        const level =
          node.type.name === 'heading' ? Number(node.attrs.level) : Infinity;
        if (level <= hiddenLevel && level !== Infinity) hiddenLevel = Infinity;
        if (hiddenLevel !== Infinity) {
          decorations.push(
            Decoration.node(pos, pos + node.nodeSize, {
              class: 'heading-hidden',
            }),
          );
          return;
        }
        if (!isCollapsibleHeading(node, pos)) return;
        if (collapsed.has(pos)) hiddenLevel = level;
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
                if (!collapsed.delete(at - 1)) collapsed.add(at - 1);
                view.dispatch(view.state.tr.setMeta(plugin, true));
              });
              return button;
            },
            {
              key: `${pos}:${collapsed.has(pos)}`,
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
      heading: { levels: [1, 2, 3] },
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
  ];
}
