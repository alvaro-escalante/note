import {
  indentWithTab,
  standardKeymap,
  toggleTabFocusMode,
} from '@codemirror/commands';
import {
  bracketMatching,
  defaultHighlightStyle,
  foldGutter,
  foldKeymap,
  indentOnInput,
  syntaxHighlighting,
} from '@codemirror/language';
import { languages } from '@codemirror/language-data';
import { Compartment, EditorSelection, EditorState } from '@codemirror/state';
import { oneDark } from '@codemirror/theme-one-dark';
import { EditorView, keymap, lineNumbers } from '@codemirror/view';
import { Node, textblockTypeInputRule } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, Selection, TextSelection } from '@tiptap/pm/state';
import { insertPoint } from '@tiptap/pm/transform';

const fence = /^```([\w+#.-]*)[ \t]$/;
const languageFor = (value: string) =>
  languages.find((entry) =>
    [entry.name, ...entry.alias, ...entry.extensions].some(
      (name) => name.toLowerCase() === value.toLowerCase(),
    ),
  );
const editability = (allowsEditing: boolean) => [
  EditorView.editable.of(allowsEditing),
  EditorState.readOnly.of(!allowsEditing),
];

export const CodeBlock = Node.create<
  Record<string, never>,
  { syncViews: Set<() => void> }
>({
  name: 'codeBlock',
  group: 'block',
  content: 'text*',
  marks: '',
  code: true,
  defining: true,
  addStorage() {
    return { syncViews: new Set() };
  },
  addAttributes() {
    return { language: { default: null } };
  },
  parseHTML() {
    return [
      {
        tag: 'pre',
        preserveWhitespace: 'full',
        getAttrs: (element) => ({
          language: element.getAttribute('data-language'),
        }),
      },
    ];
  },
  renderHTML({ node }) {
    return ['pre', { 'data-language': node.attrs.language }, ['code', 0]];
  },
  addInputRules() {
    return [
      textblockTypeInputRule({
        find: fence,
        type: this.type,
        getAttributes: (match) => ({ language: match[1] || null }),
      }),
    ];
  },
  addKeyboardShortcuts() {
    return {
      Enter: () => {
        const { $from, empty } = this.editor.state.selection;
        if (
          !empty ||
          !$from.parent.isTextblock ||
          $from.parent.type.spec.code ||
          $from.parentOffset !== $from.parent.content.size
        )
          return false;
        const match = /^```([\w+#.-]*)$/.exec($from.parent.textContent);
        if (!match) return false;
        return this.editor
          .chain()
          .deleteRange({ from: $from.start(), to: $from.end() })
          .setNode(this.name, { language: match[1] || null })
          .run();
      },
    };
  },
  addProseMirrorPlugins() {
    const { syncViews } = this.storage;
    return [
      new Plugin({
        view: (view) => {
          let editable = view.editable;
          return {
            update(next, previous) {
              if (
                next.editable === editable &&
                next.state.doc === previous.doc &&
                next.state.selection.eq(previous.selection)
              )
                return;
              editable = next.editable;
              for (const sync of syncViews) sync();
            },
          };
        },
      }),
    ];
  },
  addNodeView() {
    const editor = this.editor;
    const { syncViews } = this.storage;
    return ({ node, view, getPos }) => {
      let current = node;
      let applying = false;
      let disposed = false;
      let request = 0;
      const dom = document.createElement('div');
      dom.className = 'code-block';
      dom.contentEditable = 'false';
      const bar = document.createElement('div');
      bar.className = 'code-bar';
      const label = document.createElement('label');
      label.textContent = 'Language ';
      const picker = document.createElement('input');
      picker.placeholder = 'Plain text';
      const choices = document.createElement('datalist');
      choices.id = `languages-${crypto.randomUUID()}`;
      picker.setAttribute('list', choices.id);
      for (const language of [...languages].sort((a, b) =>
        a.name.localeCompare(b.name),
      )) {
        const choice = document.createElement('option');
        choice.value = language.name;
        choices.append(choice);
      }
      label.append(picker, choices);
      const copy = document.createElement('button');
      copy.type = 'button';
      copy.textContent = 'Copy';
      const status = document.createElement('span');
      status.setAttribute('role', 'status');
      bar.append(label, copy, status);
      dom.append(bar);
      const syntax = new Compartment();
      const theme = new Compartment();
      const editable = new Compartment();
      const dark = window.matchMedia('(prefers-color-scheme: dark)');
      function escape(
        cm: EditorView,
        direction: -1 | 1,
        check?: 'line' | 'char',
      ) {
        const position = getPos();
        const range = cm.state.selection.main;
        if (typeof position !== 'number' || (check && !range.empty))
          return false;
        const line = cm.state.doc.lineAt(range.head);
        if (
          check === 'line' &&
          (direction < 0 ? line.number > 1 : line.number < cm.state.doc.lines)
        )
          return false;
        if (
          check === 'char' &&
          range.head !== (direction < 0 ? 0 : cm.state.doc.length)
        )
          return false;
        const boundary = direction < 0 ? position : position + current.nodeSize;
        const resolved = view.state.doc.resolve(boundary);
        const next = Selection.findFrom(resolved, direction, true);
        if (next)
          view.dispatch(view.state.tr.setSelection(next).scrollIntoView());
        else {
          const paragraph = view.state.schema.nodes.paragraph?.create();
          if (!paragraph || !view.editable) return false;
          const at = insertPoint(view.state.doc, boundary, paragraph.type);
          if (at === null) return false;
          const tr = view.state.tr.insert(at, paragraph);
          view.dispatch(
            tr
              .setSelection(TextSelection.create(tr.doc, at + 1))
              .scrollIntoView(),
          );
        }
        view.focus();
        return true;
      }
      function forwardSelection(cm: EditorView) {
        const position = getPos();
        if (!cm.hasFocus || typeof position !== 'number' || applying) return;
        const { anchor, head } = cm.state.selection.main;
        const next = TextSelection.create(
          view.state.doc,
          position + 1 + anchor,
          position + 1 + head,
        );
        if (!next.eq(view.state.selection))
          view.dispatch(view.state.tr.setSelection(next));
      }
      const cm = new EditorView({
        parent: dom,
        doc: current.textContent,
        extensions: [
          // Use the same offsets as ProseMirror, including for stored CRLF text.
          EditorState.lineSeparator.of('\n'),
          EditorView.clipboardInputFilter.of((text) =>
            text.replace(/\r\n?/g, '\n'),
          ),
          lineNumbers(),
          foldGutter(),
          indentOnInput(),
          bracketMatching(),
          syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
          syntax.of([]),
          theme.of(dark.matches ? oneDark : []),
          editable.of(editability(view.editable)),
          EditorView.contentAttributes.of({
            'aria-label': 'Code editor',
            spellcheck: 'false',
          }),
          EditorView.domEventHandlers({
            focus: (_event, inner) => {
              forwardSelection(inner);
            },
          }),
          keymap.of([
            { key: 'ArrowUp', run: (inner) => escape(inner, -1, 'line') },
            { key: 'ArrowDown', run: (inner) => escape(inner, 1, 'line') },
            { key: 'ArrowLeft', run: (inner) => escape(inner, -1, 'char') },
            { key: 'ArrowRight', run: (inner) => escape(inner, 1, 'char') },
            { key: 'Escape', run: (inner) => escape(inner, 1) },
            {
              key: 'Backspace',
              run: (inner) => {
                const position = getPos();
                const paragraph = view.state.schema.nodes.paragraph?.create();
                if (
                  !view.editable ||
                  inner.state.doc.length ||
                  typeof position !== 'number' ||
                  !paragraph
                )
                  return false;
                const tr = view.state.tr.replaceWith(
                  position,
                  position + current.nodeSize,
                  paragraph,
                );
                view.dispatch(
                  tr.setSelection(TextSelection.create(tr.doc, position + 1)),
                );
                view.focus();
                return true;
              },
            },
            {
              key: 'Mod-z',
              run: () => view.editable && editor.commands.undo(),
            },
            {
              key: 'Mod-Shift-z',
              run: () => view.editable && editor.commands.redo(),
            },
            {
              key: 'Ctrl-y',
              run: () => view.editable && editor.commands.redo(),
            },
            { key: 'Ctrl-m', mac: 'Shift-Alt-m', run: toggleTabFocusMode },
            indentWithTab,
            ...foldKeymap,
            ...standardKeymap,
          ]),
          EditorView.updateListener.of((update) => {
            if (applying) return;
            const position = getPos();
            if (update.docChanged && typeof position === 'number') {
              const tr = view.state.tr;
              update.changes.iterChanges((from, to, newFrom, _newTo, text) => {
                const start = position + 1 + newFrom;
                tr.insertText(text.toString(), start, start + to - from);
              });
              const { anchor, head } = update.state.selection.main;
              view.dispatch(
                tr.setSelection(
                  TextSelection.create(
                    tr.doc,
                    position + 1 + anchor,
                    position + 1 + head,
                  ),
                ),
              );
            } else if (update.selectionSet) forwardSelection(update.view);
          }),
        ],
      });
      function refreshLanguage() {
        const value =
          typeof current.attrs.language === 'string'
            ? current.attrs.language
            : '';
        picker.value = value;
        const entry = languageFor(value);
        const ticket = ++request;
        status.textContent = '';
        cm.dispatch({ effects: syntax.reconfigure([]) });
        if (entry)
          void entry.load().then(
            (support) => {
              if (!disposed && ticket === request)
                cm.dispatch({ effects: syntax.reconfigure(support) });
            },
            () => {
              if (!disposed && ticket === request)
                status.textContent = 'Language could not be loaded';
            },
          );
      }
      function syncView() {
        if (disposed || applying) return;
        const allowsEditing = view.editable;
        if (cm.state.facet(EditorState.readOnly) === allowsEditing) {
          picker.disabled = !allowsEditing;
          cm.dispatch({
            effects: editable.reconfigure(editability(allowsEditing)),
          });
        }
        if (cm.hasFocus) syncSelection();
      }
      function syncSelection() {
        const position = getPos();
        if (
          typeof position !== 'number' ||
          disposed ||
          (!view.hasFocus() && !cm.hasFocus)
        )
          return;
        const selection = view.state.selection;
        const start = position + 1;
        if (
          !(selection instanceof TextSelection) ||
          selection.from < start ||
          selection.to >= position + current.nodeSize
        ) {
          if (cm.hasFocus && view.editable) view.focus();
          return;
        }
        const anchor = selection.anchor - start;
        const head = selection.head - start;
        if (
          cm.hasFocus &&
          cm.state.selection.main.anchor === anchor &&
          cm.state.selection.main.head === head
        )
          return;
        applying = true;
        try {
          const clamp = (offset: number) =>
            Math.min(offset, cm.state.doc.length);
          cm.dispatch({
            selection: EditorSelection.single(clamp(anchor), clamp(head)),
          });
          if (!cm.hasFocus) cm.focus();
        } finally {
          applying = false;
        }
      }
      picker.addEventListener('change', () => {
        const position = getPos();
        if (typeof position === 'number' && view.editable)
          view.dispatch(
            view.state.tr.setNodeMarkup(position, undefined, {
              ...current.attrs,
              language: picker.value.trim().slice(0, 60) || null,
            }),
          );
      });
      copy.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(cm.state.doc.toString());
          status.textContent = 'Copied';
        } catch {
          status.textContent = 'Clipboard unavailable';
        }
      });
      const refreshTheme = () =>
        cm.dispatch({
          effects: theme.reconfigure(dark.matches ? oneDark : []),
        });
      dark.addEventListener('change', refreshTheme);
      picker.disabled = !view.editable;
      syncViews.add(syncView);
      refreshLanguage();
      return {
        dom,
        update(next: PMNode) {
          if (next.type !== current.type) return false;
          const changedLanguage =
            next.attrs.language !== current.attrs.language;
          current = next;
          applying = true;
          try {
            const old = cm.state.doc.toString();
            const text = next.textContent;
            if (old !== text) {
              let from = 0;
              let end = 0;
              while (
                from < old.length &&
                from < text.length &&
                old[from] === text[from]
              )
                from++;
              while (
                end < old.length - from &&
                end < text.length - from &&
                old[old.length - 1 - end] === text[text.length - 1 - end]
              )
                end++;
              cm.dispatch({
                changes: {
                  from,
                  to: old.length - end,
                  insert: text.slice(from, text.length - end),
                },
              });
            }
            if (changedLanguage) refreshLanguage();
          } finally {
            applying = false;
          }
          return true;
        },
        setSelection() {
          // Use the current selection after ProseMirror finishes rendering.
          queueMicrotask(syncSelection);
        },
        stopEvent: () => true,
        ignoreMutation: () => true,
        destroy() {
          disposed = true;
          syncViews.delete(syncView);
          dark.removeEventListener('change', refreshTheme);
          cm.destroy();
        },
      };
    };
  },
});
