import { Extension, Node, wrappingInputRule } from '@tiptap/core';
import { BulletList, TaskItem, TaskList } from '@tiptap/extension-list';
import { TableKit } from '@tiptap/extension-table';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import StarterKit from '@tiptap/starter-kit';
import { CodeBlock } from './code-block.js';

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
});

const CollapsibleHeadings = Extension.create({
  name: 'collapsibleHeadings',
  addProseMirrorPlugins() {
    const collapsed = new Set<number>();
    const plugin: Plugin<DecorationSet> = new Plugin({
      state: {
        init: () => DecorationSet.empty,
        apply(tr) {
          if (tr.docChanged) {
            const previous = [...collapsed];
            collapsed.clear();
            for (const pos of previous) {
              const mapped = tr.mapping.mapResult(pos, 1);
              if (
                !mapped.deleted &&
                tr.doc.nodeAt(mapped.pos)?.type.name === 'heading'
              )
                collapsed.add(mapped.pos);
            }
          }
          const decorations: Decoration[] = [];
          let hiddenLevel = Infinity;
          tr.doc.forEach((node, pos) => {
            const level =
              node.type.name === 'heading'
                ? Number(node.attrs.level)
                : Infinity;
            if (level <= hiddenLevel && level !== Infinity)
              hiddenLevel = Infinity;
            if (hiddenLevel !== Infinity) {
              decorations.push(
                Decoration.node(pos, pos + node.nodeSize, {
                  class: 'heading-hidden',
                }),
              );
              return;
            }
            if (level === Infinity) return;
            if (collapsed.has(pos)) hiddenLevel = level;
            decorations.push(
              Decoration.widget(
                pos + 1,
                (view, getPos) => {
                  const button = document.createElement('button');
                  button.type = 'button';
                  button.className = 'heading-toggle';
                  button.contentEditable = 'false';
                  const closed = collapsed.has(pos);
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
                  const path = document.createElementNS(
                    svg.namespaceURI,
                    'path',
                  );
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
          return DecorationSet.create(tr.doc, decorations);
        },
      },
      props: { decorations: (state) => plugin.getState(state) },
    });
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
            !transactions.some((tr) => tr.docChanged)
          )
            return null;
          const lists: { pos: number; node: PMNode }[] = [];
          state.doc.descendants((node, pos) => {
            if (node.type.name === 'taskList') lists.push({ pos, node });
          });
          const tr = state.tr;
          for (const { pos } of lists.reverse()) {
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
