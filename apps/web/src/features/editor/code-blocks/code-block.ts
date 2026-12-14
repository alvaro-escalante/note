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
import { chevron, createCodeHeader, PLAIN_TEXT } from './code-header.js';
import { detectLanguage } from './detect-language.js';
import { t } from '../../../shared/i18n/i18n.js';
import { isDark, onThemeChange } from '../../settings/theme.js';

const fence = /^```([\w+#.-]*)[ \t]$/;

const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

/**
 * Code copied from a code block goes on the clipboard as this HTML too, so a
 * paste into a note is a code block again (with its language), not Markdown.
 */
export const codeBlockHtml = (code: string, language: unknown): string => {
  const attribute =
    typeof language === 'string' && language
      ? ` data-language="${escapeHtml(language)}"`
      : '';
  return `<pre${attribute}><code>${escapeHtml(code)}</code></pre>`;
};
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
  {
    syncViews: Set<() => void>;
    mountViews: Map<Element, () => void>;
    observer?: IntersectionObserver;
  }
>({
  name: 'codeBlock',
  group: 'block',
  content: 'text*',
  marks: '',
  code: true,
  defining: true,
  addStorage() {
    return { syncViews: new Set(), mountViews: new Map() };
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
    // The code is its own editor, which the browser's caret cannot reach:
    // the arrow keys step into it from the line above or below by hand.
    // Up lands on its last line, Down on its first.
    const enterCode = (direction: -1 | 1, by: 'line' | 'char') => {
      const { state, view } = this.editor;
      const { selection } = state;
      const { $head } = selection;
      if (
        !selection.empty ||
        !(selection instanceof TextSelection) ||
        $head.depth < 1 ||
        $head.parent.type.spec.code
      )
        return false;
      const atEdge =
        by === 'line'
          ? view.endOfTextblock(direction < 0 ? 'up' : 'down')
          : $head.parentOffset ===
            (direction < 0 ? 0 : $head.parent.content.size);
      if (!atEdge) return false;
      const $edge = state.doc.resolve(
        direction < 0 ? $head.before() : $head.after(),
      );
      const code = direction < 0 ? $edge.nodeBefore : $edge.nodeAfter;
      if (!code?.type.spec.code) return false;
      const start =
        direction < 0 ? $edge.pos - code.nodeSize + 1 : $edge.pos + 1;
      const text = code.textContent;
      // Entering from below lands on the last character, or line.
      const fromBelow =
        by === 'char' ? text.length : text.lastIndexOf('\n') + 1;
      const offset = direction > 0 ? 0 : fromBelow;
      view.dispatch(
        state.tr
          .setSelection(TextSelection.create(state.doc, start + offset))
          .scrollIntoView(),
      );
      return true;
    };
    return {
      ArrowUp: () => enterCode(-1, 'line'),
      ArrowDown: () => enterCode(1, 'line'),
      ArrowLeft: () => enterCode(-1, 'char'),
      ArrowRight: () => enterCode(1, 'char'),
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
      // Backspace at the start of the line below a code block never pulls
      // that line into the code. A blank line there is removed, so the text
      // moves up; on a line with text the caret goes to the end of the code.
      Backspace: () => {
        const { state, view } = this.editor;
        const { $from, empty } = state.selection;
        if (!empty || $from.depth !== 1 || $from.parentOffset > 0) return false;
        const index = $from.index(0);
        const previous = index > 0 ? state.doc.child(index - 1) : undefined;
        if (!previous?.type.spec.code || $from.parent.type.spec.code)
          return false;
        const line = $from.parent;
        if (!line.content.size) return false;
        if (line.firstChild?.type.name === 'hardBreak') {
          view.dispatch(state.tr.delete($from.pos, $from.pos + 1));
          return true;
        }
        const end = $from.before(1) - 1;
        view.dispatch(
          state.tr.setSelection(TextSelection.create(state.doc, end)),
        );
        return true;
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
    const storage = this.storage;
    const { syncViews, mountViews } = storage;
    return ({ node, view, getPos }) => {
      let current = node;
      let applying = false;
      let disposed = false;
      let request = 0;
      // The language guessed for a block with none stored; see
      // detect-language.ts. Guessed again a moment after typing stops.
      let detected: string | null = null;
      let detectTimer: ReturnType<typeof setTimeout> | undefined;
      let cm: EditorView | undefined;
      let headerEditable = view.editable;
      const dom = document.createElement('div');
      dom.className = 'code-block';
      dom.setAttribute('spellcheck', 'false');
      dom.contentEditable = 'false';
      const header = createCodeHeader({
        changeLanguage: (language) => {
          const position = getPos();
          const previous = current.attrs.language;
          if (
            typeof position === 'number' &&
            view.editable &&
            previous !== language &&
            !(
              typeof previous === 'string' &&
              languageFor(previous)?.name === language
            )
          )
            view.dispatch(
              view.state.tr.setNodeMarkup(position, undefined, {
                ...current.attrs,
                language,
              }),
            );
        },
        readCode: () => current.textContent,
        readHtml: () =>
          codeBlockHtml(current.textContent, current.attrs.language),
        focusEditor: () => mount().focus(),
        removeBlock: () => {
          const position = getPos();
          if (typeof position !== 'number' || !view.editable) return;
          const tr = view.state.tr.delete(
            position,
            position + current.nodeSize,
          );
          const at = Math.min(position, tr.doc.content.size);
          view.dispatch(
            tr
              .setSelection(Selection.near(tr.doc.resolve(at)))
              .scrollIntoView(),
          );
          view.focus();
        },
      });
      const status = document.createElement('span');
      status.className = 'sr-only';
      status.setAttribute('role', 'status');
      header.dom.append(status);
      dom.append(header.dom);
      const preview = document.createElement('pre');
      preview.className = 'code-preview';
      preview.textContent = current.textContent;
      preview.tabIndex = 0;
      preview.setAttribute('aria-label', t('Code editor'));
      const mount = () => {
        if (cm) return cm;
        unobserve();
        preview.remove();
        const inner = new EditorView({
          parent: dom,
          doc: current.textContent,
          extensions: [
            // Use the same offsets as ProseMirror, including for stored CRLF text.
            EditorState.lineSeparator.of('\n'),
            EditorView.clipboardInputFilter.of((text) =>
              text.replace(/\r\n?/g, '\n'),
            ),
            foldGutter({
              // The language picker's chevron, pointing right when folded.
              markerDOM: (open) => {
                const marker = document.createElement('span');
                marker.className = 'code-fold-marker';
                marker.dataset.open = String(open);
                marker.title = open ? t('Fold lines') : t('Unfold lines');
                marker.innerHTML = chevron;
                return marker;
              },
            }),
            // After the fold markers, whose gutter takes no width (styles/code-blocks.css).
            lineNumbers(),
            indentOnInput(),
            bracketMatching(),
            syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
            syntax.of([]),
            theme.of(isDark() ? oneDark : []),
            editable.of(editability(view.editable)),
            EditorView.contentAttributes.of({
              'aria-label': t('Code editor'),
              spellcheck: 'false',
            }),
            EditorView.domEventHandlers({
              focus: (_event, inner) => {
                forwardSelection(inner);
              },
              copy: (event, inner) => copyAsCode(event, inner, false),
              cut: (event, inner) => copyAsCode(event, inner, true),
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
                  const { doc, selection } = inner.state;
                  if (!view.editable) return false;
                  // At the very start of code there is nothing to delete, so
                  // Backspace selects all of it: the next press empties the
                  // block and the one after that removes it.
                  if (
                    doc.length &&
                    selection.ranges.length === 1 &&
                    selection.main.empty &&
                    selection.main.head === 0
                  ) {
                    inner.dispatch({
                      selection: EditorSelection.single(0, doc.length),
                      userEvent: 'select',
                    });
                    return true;
                  }
                  if (doc.length || typeof position !== 'number' || !paragraph)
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
                update.changes.iterChanges(
                  (from, to, newFrom, _newTo, text) => {
                    const start = position + 1 + newFrom;
                    tr.insertText(text.toString(), start, start + to - from);
                  },
                );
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
        cm = inner;
        refreshLanguage(inner);
        stopTheme = onThemeChange(refreshTheme);
        return inner;
      };
      preview.addEventListener('focus', () => mount().focus());
      dom.append(preview);
      const syntax = new Compartment();
      const theme = new Compartment();
      const editable = new Compartment();
      let stopTheme: (() => void) | undefined;
      const escape = (
        cm: EditorView,
        direction: -1 | 1,
        check?: 'line' | 'char',
      ) => {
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
      };
      const forwardSelection = (cm: EditorView) => {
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
      };
      const unobserve = () => {
        mountViews.delete(dom);
        storage.observer?.unobserve(dom);
        if (!mountViews.size) {
          storage.observer?.disconnect();
          storage.observer = undefined;
        }
      };
      // Whole lines or the whole block copied from here paste into a note as
      // a code block. A few characters within a line copy as plain text, and
      // an empty selection keeps CodeMirror's own copy of the line.
      const copyAsCode = (
        event: ClipboardEvent,
        inner: EditorView,
        cut: boolean,
      ) => {
        const data = event.clipboardData;
        const { state } = inner;
        const ranges = state.selection.ranges.filter((range) => !range.empty);
        if (!data || !ranges.length) return false;
        const text = ranges
          .map((range) => state.sliceDoc(range.from, range.to))
          .join('\n');
        if (!text.includes('\n') && text !== state.doc.toString()) return false;
        if (cut && state.readOnly) return false;
        data.clearData();
        data.setData('text/plain', text);
        data.setData('text/html', codeBlockHtml(text, current.attrs.language));
        event.preventDefault();
        if (cut)
          inner.dispatch({
            changes: ranges,
            userEvent: 'delete.cut',
            scrollIntoView: true,
          });
        return true;
      };
      const refreshLanguage = (inner?: EditorView) => {
        const stored =
          typeof current.attrs.language === 'string'
            ? current.attrs.language
            : '';
        detected = stored ? null : detectLanguage(current.textContent);
        const value = stored || detected || '';
        const entry = value === PLAIN_TEXT ? undefined : languageFor(value);
        header.setLanguage(
          entry?.name ??
            (value && value !== PLAIN_TEXT ? value : t('Plain text')),
        );
        if (!inner) return;
        const ticket = ++request;
        status.textContent = '';
        inner.dispatch({ effects: syntax.reconfigure([]) });
        if (entry)
          void entry.load().then(
            (support) => {
              if (!disposed && ticket === request)
                inner.dispatch({ effects: syntax.reconfigure(support) });
            },
            () => {
              if (!disposed && ticket === request)
                status.textContent = 'Language could not be loaded';
            },
          );
      };
      // A paste is guessed at once; typing, a moment after it stops.
      const redetect = (now: boolean) => {
        clearTimeout(detectTimer);
        const run = () => {
          if (disposed || current.attrs.language) return;
          if (detectLanguage(current.textContent) !== detected)
            refreshLanguage(cm);
        };
        if (now) run();
        else detectTimer = setTimeout(run, 500);
      };
      const syncView = () => {
        if (disposed || applying) return;
        const allowsEditing = view.editable;
        if (headerEditable !== allowsEditing) {
          headerEditable = allowsEditing;
          header.setEditable(allowsEditing);
        }
        if (!cm) return;
        if (cm.state.facet(EditorState.readOnly) === allowsEditing) {
          cm.dispatch({
            effects: editable.reconfigure(editability(allowsEditing)),
          });
        }
        if (cm.hasFocus) syncSelection();
      };
      const syncSelection = () => {
        const position = getPos();
        if (
          typeof position !== 'number' ||
          disposed ||
          (!view.hasFocus() && !cm?.hasFocus)
        )
          return;
        const selection = view.state.selection;
        const start = position + 1;
        if (
          !(selection instanceof TextSelection) ||
          selection.from < start ||
          selection.to >= position + current.nodeSize
        ) {
          if (cm?.hasFocus && view.editable) view.focus();
          return;
        }
        const inner = mount();
        const anchor = selection.anchor - start;
        const head = selection.head - start;
        if (
          inner.hasFocus &&
          inner.state.selection.main.anchor === anchor &&
          inner.state.selection.main.head === head
        )
          return;
        applying = true;
        try {
          const clamp = (offset: number) =>
            Math.min(offset, inner.state.doc.length);
          inner.dispatch({
            selection: EditorSelection.single(clamp(anchor), clamp(head)),
          });
          if (!inner.hasFocus) inner.focus();
        } finally {
          applying = false;
        }
      };
      const refreshTheme = (dark: boolean) =>
        cm?.dispatch({
          effects: theme.reconfigure(dark ? oneDark : []),
        });
      header.setEditable(headerEditable);
      syncViews.add(syncView);
      refreshLanguage();
      if (typeof IntersectionObserver === 'function') {
        storage.observer ??= new IntersectionObserver((entries) => {
          for (const entry of entries)
            if (entry.isIntersecting) mountViews.get(entry.target)?.();
        });
        mountViews.set(dom, mount);
        storage.observer.observe(dom);
      } else mount();
      return {
        dom,
        update(next: PMNode) {
          if (next.type !== current.type) return false;
          if (next === current) return true;
          const changedLanguage =
            next.attrs.language !== current.attrs.language;
          const grew = next.content.size - current.content.size;
          const changedText = !next.content.eq(current.content);
          current = next;
          // Edits made in CodeMirror arrive here with its text already
          // updated, so detection keys off the node's text, not CodeMirror's.
          if (changedText && !changedLanguage && !next.attrs.language)
            redetect(Math.abs(grew) > 20);
          if (!cm) {
            preview.textContent = next.textContent;
            if (changedLanguage) refreshLanguage();
            return true;
          }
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
            if (changedLanguage) refreshLanguage(cm);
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
          clearTimeout(detectTimer);
          unobserve();
          syncViews.delete(syncView);
          stopTheme?.();
          header.destroy();
          cm?.destroy();
        },
      };
    };
  },
});
