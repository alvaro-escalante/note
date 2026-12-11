import { noteBody, type NoteBody } from '@note/shared';
import { getMarkRange } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import {
  EditorContent,
  useEditor,
  useEditorState,
  type Editor,
} from '@tiptap/react';
import {
  NodeSelection,
  TextSelection,
  Selection,
  type Transaction,
} from '@tiptap/pm/state';
import { CellSelection } from '@tiptap/pm/tables';
import { undoDepth } from '@tiptap/pm/history';
import {
  Bold,
  Check,
  Copy,
  Italic,
  Maximize2,
  Minimize2,
  Strikethrough,
  Underline,
  Code,
  CodeXml,
  Columns3,
  Minus,
  Pencil,
  Rows3,
  Trash2,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { ToolbarPopover } from '../../app/toolbar.js';
import { MoreButton } from '../../shared/menu/menu.js';
import { usePanes } from '../../app/panes.js';
import {
  AddLinkIcon,
  ChecklistIcon,
  CodeBlockIcon,
  MarkdownIcon,
  PdfIcon,
} from './toolbar/toolbar-icons.js';
import {
  copyNote,
  downloadMarkdown,
  downloadPdf,
  exportFileName,
} from './markdown/export-note.js';
import { trackDownload } from '../downloads/toast.js';
import { desktop } from '../../platform/desktop.js';
import { hashBody } from '../../data/localContent.js';
import type { Note, NoteSummary } from '../../data/repository.js';
import { sameBody, type Drafts } from './drafts.js';
import { extensions } from './extensions.js';
import { clearActiveEditor, setActiveEditor } from './active-editor.js';
import {
  formatCommands,
  formatShortcuts,
  formatState,
  shortcutLabel,
  textStyles,
} from './toolbar/format-commands.js';
import {
  LinkDialog,
  noteLabel,
  type LinkTarget,
} from './toolbar/link-dialog.js';
import { TablePicker } from './tables/table-picker.js';
import { belowContent, caretBelowContent } from './caret-below.js';
import { markdownToDoc, pasteMarkdown } from './markdown/markdown-paste.js';
import {
  docToMarkdown,
  selectionToText,
} from './markdown/markdown-serialize.js';
import { cleanClipboard } from './markdown/sanitize-paste.js';
import { saveTiming } from '../../data/save-config.js';
import {
  ATTACH_FILES_EVENT,
  takePendingFiles,
} from '../attachments/drop-overlay.js';
import { DraftNoteFooter, type SaveStatus } from './footer/note-footer.js';
import {
  defaultSpelling,
  spellChecker,
  type SpellingSettings,
} from '../spelling/checker.js';
import { EditorMenu, type EditorMenuTarget } from '../spelling/editor-menu.js';
import {
  bodyJSON,
  misspellingAt,
  noteChecksSpelling,
  Spelling,
} from '../spelling/extension.js';
import {
  AttachmentPicker,
  attachmentExtension,
  type AttachmentService,
} from '../attachments/index.js';
import { t } from '../../shared/i18n/i18n.js';
import { LockIcon } from '../lock/lock-icon.js';
import { lockSession } from '../lock/session.js';

const SOURCE_EDIT = 'markdownSource';
const SOURCE_APPLY_MS = 400;

// The phone layout, which has no right-click menu.
const phoneLayout = () => !!window.matchMedia?.('(max-width: 760px)').matches;

const isTableNodeSelection = (selection: Selection) =>
  selection instanceof NodeSelection && selection.node.type.name === 'table';

type LinkSelection = {
  from: number;
  to: number;
  doc: ProseMirrorNode;
  name: string;
  href: string;
  shortcut?: boolean;
};

export const NoteEditor = ({
  note,
  drafts,
  sortTasks,
  openNote,
  attachments,
  focusOnOpen,
  saveStatus = 'saved',
  syncMessage,
  backlinks,
  retry,
  scrollPositions,
  locked = false,
  menuOpen = false,
  onNoteActions,
  spelling = defaultSpelling,
  onSpellingChange,
}: {
  note: Note;
  drafts: Drafts;
  sortTasks: boolean;
  openNote: (id: string) => void;
  attachments?: AttachmentService;
  focusOnOpen?: boolean;
  saveStatus?: SaveStatus;
  /** Why sync stopped, shown on the footer's cloud. */
  syncMessage?: string;
  backlinks?: NoteSummary[];
  retry?: () => void;
  scrollPositions?: Map<string, number>;
  locked?: boolean;
  menuOpen?: boolean;
  onNoteActions?: (anchor: HTMLButtonElement) => void;
  spelling?: SpellingSettings;
  onSpellingChange?: (next: SpellingSettings) => void;
}) => {
  const hasConflict = useSyncExternalStore(
    drafts.subscribe,
    () => !!drafts.get(note.id).conflict,
  );
  const sorted = useRef(sortTasks);
  sorted.current = sortTasks;
  const navigate = useRef(openNote);
  navigate.current = openNote;
  const [linkSelection, setLinkSelection] = useState<LinkSelection>();
  const linkOpen = useRef(false);
  linkOpen.current = !!linkSelection;
  const [attachmentError, setAttachmentError] = useState('');
  const exportNote = (run: typeof downloadPdf) => {
    if (!editor) return false;
    const pdf = run === downloadPdf;
    const fail = (error: unknown) =>
      setAttachmentError(
        error instanceof Error ? error.message : t('Could not export note.'),
      );
    // A browser prints the PDF through its own dialog: no card for that.
    if (pdf && !desktop?.printPdf) {
      void run(editor, note.title).catch(fail);
      return true;
    }
    void trackDownload(exportFileName(note.title, pdf ? 'pdf' : 'md'), () =>
      run(editor, note.title),
    ).catch(() => undefined);
    return true;
  };
  // The Markdown source view: a plain text editor over the same document.
  const [sourceMode, setSourceMode] = useState(false);
  const sourceRef = useRef<HTMLTextAreaElement>(null);
  // The Markdown last generated from, or applied to, the document.
  const sourceBase = useRef('');
  const [editorMenu, setEditorMenu] = useState<EditorMenuTarget>();
  const closeEditorMenu = useCallback(() => setEditorMenu(undefined), []);
  const editable = !note.deletedAt && !locked;
  const richTools = editable && !sourceMode;
  const restoreScroll = useCallback(
    (element: HTMLDivElement | null) => {
      if (element) element.scrollTop = scrollPositions?.get(note.id) ?? 0;
    },
    [note.id, scrollPositions],
  );
  // The workspace keys this editor subtree by note id, not by revision.
  const [initialBody] = useState(() => {
    const pending = drafts.get(note.id).pending?.body;
    return typeof pending === 'function'
      ? noteBody.parse(pending())
      : (pending ?? note.body);
  });
  const lastIncoming = useRef(note.body);
  const lastConflict = useRef<NoteBody | undefined>(undefined);
  const lastEdit = useRef(-Infinity);
  const editor = useEditor({
    // Suspense can delay committing this component after its initial render.
    immediatelyRender: false,
    shouldRerenderOnTransaction: false,
    enablePasteRules: false,
    extensions: [
      cleanClipboard,
      ...extensions(() => sorted.current, note.id),
      Spelling.configure({ checker: spellChecker() }),
      attachmentExtension(
        attachments
          ? {
              service: attachments,
              noteId: note.id,
              onError: (error) =>
                setAttachmentError(
                  error instanceof Error
                    ? error.message
                    : t('Attachment could not be added.'),
                ),
            }
          : undefined,
      ),
    ],
    content: initialBody,
    editable,
    editorProps: {
      attributes: {
        'aria-label': t('Note body'),
        role: 'textbox',
        'aria-multiline': 'true',
        'aria-readonly': String(!editable),
      },
      handlePaste: pasteMarkdown,
      clipboardTextSerializer: (_slice, view) =>
        selectionToText(view.state.selection),
      handleDOMEvents: {
        contextmenu: (view, event) => {
          // Shift keeps the browser's own menu.
          if (event.shiftKey) return false;
          event.preventDefault();
          const at = view.posAtCoords({
            left: event.clientX,
            top: event.clientY,
          });
          const cell =
            event.target instanceof Element &&
            event.target.closest('td, th') !== null;
          // The table items act on the cell clicked, so the caret moves
          // there unless the selection is already in that cell or spans cells.
          if (cell && at) {
            const { selection, doc } = view.state;
            const $at = doc.resolve(at.pos);
            const inCell = (depth: number) =>
              ['tableCell', 'tableHeader'].includes($at.node(depth).type.name);
            let depth = $at.depth;
            while (depth > 0 && !inCell(depth)) depth--;
            const outside =
              depth > 0 &&
              !(selection instanceof CellSelection) &&
              (selection.from < $at.start(depth) ||
                selection.to > $at.end(depth));
            if (outside)
              view.dispatch(
                view.state.tr.setSelection(TextSelection.near($at)),
              );
          }
          setEditorMenu({
            point: { x: event.clientX, y: event.clientY },
            flag: at ? misspellingAt(view.state, at.pos) : undefined,
            table: cell,
          });
          return true;
        },
        click: (_view, event) => {
          const link =
            event.target instanceof Element
              ? event.target.closest<HTMLElement>('[data-note-id]')
              : null;
          if (!link?.dataset.noteId) {
            const external =
              event.target instanceof Element
                ? event.target.closest<HTMLAnchorElement>('a[href]')
                : null;
            if (
              !external ||
              (!event.metaKey && !event.ctrlKey && _view.editable)
            )
              return false;
            event.preventDefault();
            if (
              ['http:', 'https:', 'mailto:', 'tel:'].includes(external.protocol)
            )
              window.open(external.href, '_blank', 'noopener,noreferrer');
            return true;
          }
          event.preventDefault();
          navigate.current(link.dataset.noteId);
          return true;
        },
      },
    },
    onUpdate: ({ editor, transaction }) => {
      lastEdit.current = Date.now();
      const doc = editor.state.doc;
      drafts.edit(note.id, () => bodyJSON(doc));
      if (transaction.getMeta(SOURCE_EDIT)) return;
      const { $from, empty } = editor.state.selection;
      if (
        empty &&
        !$from.parent.type.spec.code &&
        $from.parentOffset >= 2 &&
        $from.parent.textBetween($from.parentOffset - 2, $from.parentOffset) ===
          '>>'
      ) {
        setLinkSelection({
          from: $from.pos - 2,
          to: $from.pos,
          doc: editor.state.doc,
          name: '',
          href: '',
          shortcut: true,
        });
      } else if (linkOpen.current) setLinkSelection(undefined);
    },
  });
  useEffect(() => {
    if (!editor) return;
    const attach = (files: readonly File[]) => {
      if (files.length) editor.commands.addAttachments(files);
    };
    attach(takePendingFiles());
    const listener = (event: Event) =>
      attach((event as CustomEvent<File[]>).detail ?? []);
    window.addEventListener(ATTACH_FILES_EVENT, listener);
    return () => window.removeEventListener(ATTACH_FILES_EVENT, listener);
  }, [editor]);
  useEffect(() => {
    if (!editor) return;
    setActiveEditor(editor, undoDepth);
    return () => clearActiveEditor(editor);
  }, [editor]);
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    editor.setEditable(editable, false);
    editor.view.dom.setAttribute('aria-readonly', String(!editable));
  }, [editor, editable]);
  useLayoutEffect(() => {
    if (!focusOnOpen || !editor || editor.isDestroyed) return;
    const { view } = editor;
    const selection = Selection.atStart(view.state.doc);
    if (!view.state.selection.eq(selection))
      view.dispatch(view.state.tr.setSelection(selection));
    view.focus();
  }, [editor, focusOnOpen]);
  useEffect(() => {
    if (!editor) return;
    const next = note.body;
    let doc: ProseMirrorNode | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let cancelled = false;
    const apply = async () => {
      clearTimeout(timer);
      if (cancelled || editor.isDestroyed || drafts.get(note.id).pending)
        return;
      const conflict = drafts.get(note.id).conflictBody;
      const confirmedConflict =
        conflict &&
        conflict !== lastConflict.current &&
        sameBody(conflict, next);
      if (!confirmedConflict && lastIncoming.current === next) return;
      if (!confirmedConflict && drafts.isOwnBody(note)) {
        lastIncoming.current = next;
        return;
      }
      const accept = () => {
        lastIncoming.current = next;
        lastConflict.current = conflict;
      };
      const delay =
        lastEdit.current + saveTiming.remoteApplyIdleMs - Date.now();
      if (editor.view.composing || (editor.isFocused && delay > 0)) {
        timer = setTimeout(() => void apply(), Math.max(delay, 50));
        return;
      }
      doc ??= editor.schema.nodeFromJSON(next);
      const current = editor.state.doc;
      if (current.eq(doc)) {
        accept();
        return;
      }
      let isEcho = false;
      if (note.bodyHash && globalThis.crypto?.subtle) {
        try {
          isEcho =
            (await hashBody(noteBody.parse(bodyJSON(current)))) ===
            note.bodyHash;
        } catch (error) {
          console.warn('Could not hash the editor document', error);
        }
      }
      if (
        cancelled ||
        editor.isDestroyed ||
        drafts.get(note.id).pending ||
        editor.state.doc !== current
      )
        return;
      if (editor.view.composing) {
        timer = setTimeout(() => void apply(), 50);
        return;
      }
      accept();
      if (isEcho) return;
      const { state, view } = editor;
      // Note-level settings (such as spell checking) live on the doc node.
      const incoming = doc;
      const withAttrs = (tr: typeof state.tr) => {
        for (const [name, value] of Object.entries(incoming.attrs))
          if (tr.doc.attrs[name] !== value) tr.setDocAttribute(name, value);
        return tr;
      };
      const diffStart = current.content.findDiffStart(doc.content);
      if (diffStart === null) {
        view.dispatch(
          withAttrs(state.tr)
            .setMeta('preventUpdate', true)
            .setMeta('addToHistory', false),
        );
        return;
      }
      const start = diffStart;
      const end = current.content.findDiffEnd(doc.content);
      const overlap = Math.max(0, start - Math.min(end?.a ?? 0, end?.b ?? 0));
      const patch = withAttrs(
        state.tr.replace(
          start,
          (end?.a ?? current.content.size) + overlap,
          doc.slice(start, (end?.b ?? doc.content.size) + overlap),
        ),
      );
      // Some structural changes cannot be represented by the minimal slice.
      const tr = patch.doc.eq(doc)
        ? patch
        : withAttrs(state.tr.replaceWith(0, current.content.size, doc.content));
      if (tr !== patch && state.selection instanceof TextSelection) {
        const { anchor, head } = state.selection;
        const max = tr.doc.content.size;
        tr.setSelection(
          TextSelection.between(
            tr.doc.resolve(Math.min(anchor, max)),
            tr.doc.resolve(Math.min(head, max)),
          ),
        );
      }
      view.dispatch(
        tr.setMeta('preventUpdate', true).setMeta('addToHistory', false),
      );
    };
    const reconcile = () => void apply();
    reconcile();
    const unsubscribe = drafts.subscribe(reconcile);
    editor.on('blur', reconcile);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      unsubscribe();
      editor.off('blur', reconcile);
    };
  }, [editor, drafts, note]);
  useEffect(() => {
    if (!editor || !sourceMode) return;
    const textarea = sourceRef.current;
    if (!textarea) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const apply = () => {
      clearTimeout(timer);
      timer = undefined;
      const text = textarea.value;
      if (editor.isDestroyed || text === sourceBase.current) return;
      sourceBase.current = text;
      const { state, view } = editor;
      const doc = markdownToDoc(text, state.schema, textarea.ownerDocument);
      view.dispatch(
        state.tr
          .replaceWith(0, state.doc.content.size, doc.content)
          .setMeta(SOURCE_EDIT, true),
      );
    };
    // Parsing waits for a pause in typing, off the keystroke path.
    const input = () => {
      clearTimeout(timer);
      timer = setTimeout(apply, SOURCE_APPLY_MS);
    };
    // Remote changes refresh the source while it has no local edits.
    const transaction = ({ transaction }: { transaction: Transaction }) => {
      if (
        !transaction.docChanged ||
        transaction.getMeta(SOURCE_EDIT) ||
        timer !== undefined ||
        textarea.value !== sourceBase.current
      )
        return;
      sourceBase.current = docToMarkdown(editor.state.doc);
      textarea.value = sourceBase.current;
    };
    textarea.addEventListener('input', input);
    editor.on('transaction', transaction);
    return () => {
      textarea.removeEventListener('input', input);
      editor.off('transaction', transaction);
      // Leaving the view, or the note, keeps what was typed.
      if (timer !== undefined) apply();
    };
  }, [editor, sourceMode]);
  // A click in the space under the note starts a line below it.
  useEffect(() => {
    const scroller = editor?.view.dom.closest<HTMLElement>('.editor-scroll');
    if (!editor || !scroller || sourceMode) return;
    const mousedown = (event: MouseEvent) => {
      if (
        event.button !== 0 ||
        !(
          event.target === scroller ||
          (event.target instanceof Element &&
            event.target.classList.contains('editor-content'))
        ) ||
        !editor.isEditable ||
        !belowContent(editor.view, event.clientY)
      )
        return;
      event.preventDefault();
      caretBelowContent(editor.view);
    };
    scroller.addEventListener('mousedown', mousedown);
    return () => scroller.removeEventListener('mousedown', mousedown);
  }, [editor, sourceMode]);
  const formatting = useEditorState({
    editor,
    selector: ({ editor }) => {
      if (!editor) return null;
      return {
        ...formatState(editor),
        canRemoveTable:
          isTableNodeSelection(editor.state.selection) ||
          editor.can().deleteTable(),
      };
    },
  });
  const noteChecked = useEditorState({
    editor,
    selector: ({ editor }) => !editor || noteChecksSpelling(editor.state.doc),
  });
  if (!editor) return null;
  const toggleSource = () => {
    if (!sourceMode) sourceBase.current = docToMarkdown(editor.state.doc);
    else requestAnimationFrame(() => editor.isDestroyed || editor.view.focus());
    setSourceMode(!sourceMode);
  };
  // Keep keyboard focus in the format popover while choosing items there.
  const focusChain = () =>
    document.activeElement?.closest('.toolbar-popover')
      ? editor.chain()
      : editor.chain().focus();
  const format = formatCommands(editor, focusChain);
  const { blockChain } = format;
  const setParagraphStyle = format.monostyled;
  const removeTable = () => {
    const chain = editor.chain().focus();
    return isTableNodeSelection(editor.state.selection)
      ? chain.deleteSelection().run()
      : chain.deleteTable().run();
  };
  const openLink = () => {
    const { doc, selection, schema } = editor.state;
    const { $from } = selection;
    const link = schema.marks.link;
    const existing = link && getMarkRange($from, link);
    const editing = existing && selection.to <= existing.to;
    const { from, to } = editing ? existing : selection;
    setLinkSelection({
      from,
      to,
      doc,
      name: doc.textBetween(from, to, ' '),
      href:
        editing && link
          ? (link.isInSet(doc.resolve(from).nodeAfter?.marks ?? [])?.attrs
              .href ?? '')
          : '',
    });
    return true;
  };
  const dismissLink = () => {
    setLinkSelection(undefined);
    editor.commands.focus();
  };
  const applyLink = (target: LinkTarget, name: string) => {
    if (!linkSelection || !editor.isEditable) return false;
    const { from, to, doc, shortcut } = linkSelection;
    if (editor.state.doc !== doc) return false;
    const { schema, tr } = editor.state;
    const link = schema.marks.link;
    const noteLink = schema.nodes.noteLink;
    if ('note' in target) {
      const $from = doc.resolve(from);
      if (
        !noteLink ||
        !$from.sameParent(doc.resolve(to)) ||
        !$from.parent.inlineContent ||
        $from.parent.type.spec.code
      )
        return false;
      const node = noteLink.create({
        noteId: target.note.id,
        label: name || noteLabel(target.note),
      });
      tr.replaceWith(
        from,
        to,
        shortcut || from === to ? [node, schema.text(' ')] : node,
      );
      if (!tr.doc.nodeAt(from)?.eq(node)) return false;
      tr.setSelection(
        TextSelection.create(
          tr.doc,
          from + node.nodeSize + (shortcut || from === to ? 1 : 0),
        ),
      );
    } else {
      if (!link) return false;
      const mark = link.create({ href: target.href });
      if (!shortcut && from !== to && name === linkSelection.name.trim()) {
        let textOnly = true;
        doc.nodesBetween(from, to, (node) => {
          if (node.isInline && !node.isText) textOnly = false;
        });
        if (!textOnly) return false;
        tr.removeMark(from, to, link).addMark(from, to, mark);
        if (!tr.doc.rangeHasMark(from, to, link)) return false;
      } else {
        const $from = doc.resolve(from);
        if (
          !$from.sameParent(doc.resolve(to)) ||
          !$from.parent.type.allowsMarkType(link)
        )
          return false;
        const marks = link.removeFromSet($from.marks());
        const content = schema.text(name || target.href, mark.addToSet(marks));
        if (!mark.isInSet(content.marks)) return false;
        tr.replaceWith(from, to, content);
        tr.setSelection(TextSelection.create(tr.doc, from + content.nodeSize));
      }
      tr.removeStoredMark(link);
    }
    if (tr.docChanged) editor.view.dispatch(tr.scrollIntoView());
    return true;
  };
  const command = (
    label: string,
    run: () => boolean,
    icon?: React.ReactNode,
  ) => (
    <button
      type="button"
      key={label}
      className={icon ? 'toolbar-icon' : undefined}
      title={icon ? label : undefined}
      aria-label={label}
      onMouseDown={(event) => event.preventDefault()}
      onClick={run}
    >
      {icon ?? label}
    </button>
  );
  const formatItem = (
    label: string,
    pressed: boolean | undefined,
    run: () => boolean,
    icon?: React.ReactNode,
    shortcut?: string,
  ) => (
    <button
      type="button"
      key={label}
      aria-label={label}
      title={
        icon
          ? shortcut
            ? `${label} (${shortcutLabel(shortcut)})`
            : label
          : undefined
      }
      aria-pressed={!!pressed}
      onMouseDown={(event) => event.preventDefault()}
      onClick={run}
    >
      {icon ?? label}
    </button>
  );
  const blockItem = (
    label: string,
    marker: React.ReactNode,
    pressed: boolean | undefined,
    run: () => boolean,
    shortcut?: string,
  ) => (
    <button
      type="button"
      key={label}
      aria-label={label}
      aria-pressed={!!pressed}
      onMouseDown={(event) => event.preventDefault()}
      onClick={run}
    >
      {pressed && <Check aria-hidden="true" />}
      <span>
        <span className="format-marker" aria-hidden="true">
          {marker}
        </span>
        {label}
      </span>
      {shortcut && <FormatShortcut binding={shortcut} />}
    </button>
  );
  // A table command closes the format popover: the table it changes is
  // under the popover on small screens.
  const tableItem = (
    label: string,
    marker: React.ReactNode,
    run: () => boolean,
  ) => (
    <button
      type="button"
      key={label}
      onMouseDown={(event) => event.preventDefault()}
      onClick={(event) => {
        event.currentTarget.closest<HTMLElement>('[popover]')?.hidePopover?.();
        run();
      }}
    >
      <span>
        <span className="format-marker" aria-hidden="true">
          {marker}
        </span>
        {label}
      </span>
    </button>
  );
  const toolbar = !note.deletedAt && (
    <div
      className="editor-toolbar"
      role="group"
      aria-label={t('Note editing tools')}
    >
      {richTools && (
        <>
          <div className="toolbar-group" role="group" aria-label="Formatting">
            <ToolbarPopover
              label={t('Text formatting')}
              icon={
                <span className="toolbar-aa" aria-hidden="true">
                  Aɑ
                </span>
              }
              persistent
              onDismiss={() => editor.view.focus()}
            >
              <div
                className="format-marks"
                role="group"
                aria-label={t('Text marks')}
              >
                {formatItem(
                  t('Bold'),
                  formatting?.active.bold,
                  () => focusChain().toggleBold().run(),
                  <Bold aria-hidden="true" />,
                  formatShortcuts.bold,
                )}
                {formatItem(
                  t('Italic'),
                  formatting?.active.italic,
                  () => focusChain().toggleItalic().run(),
                  <Italic aria-hidden="true" />,
                  formatShortcuts.italic,
                )}
                {formatItem(
                  t('Underline'),
                  formatting?.active.underline,
                  () => focusChain().toggleUnderline().run(),
                  <Underline aria-hidden="true" />,
                  formatShortcuts.underline,
                )}
                {formatItem(
                  t('Strikethrough'),
                  formatting?.active.strike,
                  () => focusChain().toggleStrike().run(),
                  <Strikethrough aria-hidden="true" />,
                  formatShortcuts.strike,
                )}
              </div>
              <div
                className="format-styles"
                role="group"
                aria-label={t('Text style')}
              >
                {textStyles.map(([label, level]) => (
                  <button
                    type="button"
                    key={label}
                    aria-pressed={formatting?.style === label}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => {
                      if (level) blockChain().setHeading({ level }).run();
                      else setParagraphStyle(false);
                    }}
                  >
                    {formatting?.style === label && (
                      <Check aria-hidden="true" />
                    )}
                    <span>{t(label)}</span>
                    <FormatShortcut binding={formatShortcuts[label]} />
                  </button>
                ))}
                <button
                  type="button"
                  className="format-rule"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() =>
                    editor.chain().focus().setHorizontalRule().run()
                  }
                >
                  <span>{t('Rule')}</span>
                </button>
              </div>
              <div className="format-lists" role="group" aria-label="Lists">
                {blockItem(
                  t('Bulleted List'),
                  '•',
                  formatting?.active.bulletList,
                  () =>
                    blockChain()
                      .toggleBulletList()
                      .updateAttributes('bulletList', { dashed: false })
                      .run(),
                  formatShortcuts.bulletList,
                )}
                {blockItem(
                  t('Dashed List'),
                  '–',
                  formatting?.active.dashedList,
                  () =>
                    blockChain()
                      .toggleBulletList()
                      .updateAttributes('bulletList', { dashed: true })
                      .run(),
                )}
                {blockItem(
                  t('Numbered List'),
                  '1.',
                  formatting?.active.orderedList,
                  () => blockChain().toggleOrderedList().run(),
                  formatShortcuts.orderedList,
                )}
              </div>
              <div
                className="format-lists format-quote"
                role="group"
                aria-label="Quote"
              >
                {blockItem(
                  t('Block Quote'),
                  <span className="format-quote-bar" />,
                  formatting?.active.blockquote,
                  () => blockChain().toggleBlockquote().run(),
                  formatShortcuts.blockquote,
                )}
              </div>
              {/* A new table's size is picked here. A table's rows and
                  columns are in its right-click menu; a phone has none, so
                  they show here inside a table on a phone. */}
              {(!formatting?.canRemoveTable || phoneLayout()) && (
                <div
                  className="format-lists format-table"
                  role="group"
                  aria-label={t('Table')}
                >
                  {formatting?.canRemoveTable ? (
                    <>
                      {tableItem(
                        t('Add row above'),
                        <Rows3 aria-hidden="true" />,
                        () => editor.chain().focus().addRowBefore().run(),
                      )}
                      {tableItem(
                        t('Add row below'),
                        <Rows3 aria-hidden="true" />,
                        () => editor.chain().focus().addRowAfter().run(),
                      )}
                      {tableItem(
                        t('Add column left'),
                        <Columns3 aria-hidden="true" />,
                        () => editor.chain().focus().addColumnBefore().run(),
                      )}
                      {tableItem(
                        t('Add column right'),
                        <Columns3 aria-hidden="true" />,
                        () => editor.chain().focus().addColumnAfter().run(),
                      )}
                      {tableItem(
                        t('Remove row'),
                        <Minus aria-hidden="true" />,
                        () => editor.chain().focus().deleteRow().run(),
                      )}
                      {tableItem(
                        t('Remove column'),
                        <Minus aria-hidden="true" />,
                        () => editor.chain().focus().deleteColumn().run(),
                      )}
                      {tableItem(
                        t('Remove table'),
                        <Trash2 aria-hidden="true" />,
                        removeTable,
                      )}
                    </>
                  ) : (
                    <TablePicker
                      insert={({ rows, cols }) =>
                        editor
                          .chain()
                          .focus()
                          .insertTable({ rows, cols, withHeaderRow: true })
                          .run()
                      }
                    />
                  )}
                </div>
              )}
            </ToolbarPopover>
            {command(
              t('Checklist'),
              () => {
                editor.commands.isolateLines();
                return editor.chain().focus().toggleTaskList().run();
              },
              <ChecklistIcon />,
            )}
          </div>
          <div
            className="toolbar-group"
            role="group"
            aria-label={t('Links and attachments')}
          >
            {command(t('Add Link'), openLink, <AddLinkIcon />)}
            {attachments && <AttachmentPicker editor={editor} />}
          </div>
          <div className="toolbar-group" role="group" aria-label="Code">
            {command(
              t('Monostyled paragraph'),
              () => setParagraphStyle(!formatting?.monostyled),
              <Code aria-hidden="true" />,
            )}
            {command(
              t('Inline code'),
              format.code,
              <CodeXml aria-hidden="true" />,
            )}
            {command(t('Code block'), format.codeBlock, <CodeBlockIcon />)}
          </div>
          <div
            className="toolbar-group"
            role="group"
            aria-label={t('Download')}
          >
            {command(
              t('Download as PDF'),
              () => exportNote(downloadPdf),
              <PdfIcon />,
            )}
            {command(
              t('Download as Markdown'),
              () => exportNote(downloadMarkdown),
              <MarkdownIcon />,
            )}
          </div>
          <RelockButton noteId={note.id} />
          <div className="toolbar-group" role="group" aria-label="View">
            <FocusButton />
          </div>
        </>
      )}
      {sourceMode ? (
        // Markdown editing: a small header in the toolbar row, which keeps
        // its height, so the note text does not move when toggling.
        <div
          className="markdown-header"
          role="group"
          aria-label={t('Markdown editor')}
        >
          <span className="markdown-header-title">{t('Markdown editor')}</span>
          <button
            type="button"
            className="markdown-back"
            onClick={toggleSource}
          >
            {t('Back to note')}
          </button>
        </div>
      ) : (
        <>
          {locked && (
            <span className="note-lock-label">
              {t('Read only on this device')}
            </span>
          )}
          <CopyNoteButton editor={editor} />
          {!locked && (
            <button
              type="button"
              className="toolbar-icon note-view-toggle"
              aria-label={t('Edit Markdown')}
              title={t('Edit Markdown')}
              aria-pressed={false}
              onClick={toggleSource}
            >
              <Pencil aria-hidden="true" />
            </button>
          )}
        </>
      )}
      {onNoteActions && (
        <MoreButton
          className="editor-note-actions"
          aria-label={t('Note actions')}
          aria-haspopup="dialog"
          aria-expanded={menuOpen}
          onClick={(event) => onNoteActions(event.currentTarget)}
        />
      )}
    </div>
  );
  return (
    <div className="document-frame">
      {toolbar}
      {attachmentError && (
        <p className="notice" role="alert">
          {attachmentError}
        </p>
      )}
      {hasConflict && (
        <div className="notice" role="status">
          {t('A newer edit won. Your submitted text is in revision history.')}
        </div>
      )}
      {linkSelection && richTools && (
        <LinkDialog
          noteId={note.id}
          initialUrl={linkSelection.href}
          initialName={linkSelection.name}
          onApply={applyLink}
          onDismiss={dismissLink}
          onRemove={
            linkSelection.href
              ? () => {
                  if (
                    !editor.isEditable ||
                    editor.state.doc !== linkSelection.doc
                  )
                    return false;
                  const { state, view } = editor;
                  const link = state.schema.marks.link;
                  if (!link) return false;
                  view.dispatch(
                    state.tr.removeMark(
                      linkSelection.from,
                      linkSelection.to,
                      link,
                    ),
                  );
                  return true;
                }
              : undefined
          }
        />
      )}
      <div
        className="editor-scroll"
        ref={restoreScroll}
        onScroll={(event) =>
          scrollPositions?.set(note.id, event.currentTarget.scrollTop)
        }
      >
        {spelling.enabled && !noteChecked && !sourceMode && (
          <p className="spelling-note-off" role="status">
            Spell check is off for this note.{' '}
            {editable && (
              <button
                type="button"
                onClick={() =>
                  editor.view.dispatch(
                    editor.state.tr.setDocAttribute('spellcheck', true),
                  )
                }
              >
                {t('Check This Note')}
              </button>
            )}
          </p>
        )}
        {sourceMode && (
          <textarea
            ref={sourceRef}
            className="markdown-source"
            aria-label={t('Markdown source')}
            defaultValue={sourceBase.current}
            readOnly={!editable}
            spellCheck={false}
            autoFocus
          />
        )}
        <EditorContent
          editor={editor}
          className="editor-content"
          hidden={sourceMode}
        />
      </div>
      {editorMenu && (
        <EditorMenu
          editor={editor}
          target={editorMenu}
          spelling={spelling}
          onLink={openLink}
          onSpellingChange={(next) => {
            spellChecker().configure(next);
            onSpellingChange?.(next);
          }}
          close={closeEditorMenu}
        />
      )}
      <DraftNoteFooter
        note={note}
        drafts={drafts}
        status={saveStatus}
        statusDetail={syncMessage}
        backlinks={backlinks}
        openNote={openNote}
        retry={retry ?? (() => void drafts.flush(note.id))}
      />
    </div>
  );
};

// Copies the whole note; the icon turns into a check for a moment.
const CopyNoteButton = ({ editor }: { editor: Editor }) => {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const label =
    state === 'copied'
      ? t('Copied')
      : state === 'failed'
        ? t('Clipboard unavailable')
        : t('Copy Note');
  const copy = () => {
    clearTimeout(timer.current);
    void copyNote(editor).then(
      () => setState('copied'),
      () => setState('failed'),
    );
    timer.current = setTimeout(() => setState('idle'), 1500);
  };
  return (
    <button
      type="button"
      className="toolbar-icon note-copy"
      aria-label={label}
      title={label}
      data-copied={state === 'copied' ? '' : undefined}
      onMouseDown={(event) => event.preventDefault()}
      onClick={copy}
    >
      {state === 'copied' ? (
        <Check aria-hidden="true" />
      ) : (
        <Copy aria-hidden="true" />
      )}
    </button>
  );
};

// While a locked note's text is showing: an open padlock that locks it again.
const RelockButton = ({ noteId }: { noteId: string }) => {
  const open = useSyncExternalStore(
    lockSession.subscribe,
    () => lockSession.shown() === noteId,
  );
  if (!open) return null;
  const label = t('Lock again');
  return (
    // A group of its own, apart from Focus.
    <div className="toolbar-group" role="group" aria-label={label}>
      <button
        type="button"
        className="toolbar-icon relock-button"
        title={label}
        aria-label={label}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => lockSession.relock()}
      >
        <LockIcon open />
      </button>
    </div>
  );
};

// Hides the sidebar and the note list together; pressed while both are hidden.
const FocusButton = () => {
  const focused = usePanes((panes) => !panes.sidebar && !panes.list);
  const focus = usePanes((panes) => panes.focus);
  const label = focused ? t('Exit focus') : 'Focus';
  return (
    <button
      type="button"
      className="toolbar-icon focus-toggle"
      title={label}
      aria-label={label}
      aria-pressed={focused}
      onMouseDown={(event) => event.preventDefault()}
      onClick={focus}
    >
      {focused ? (
        <Minimize2 aria-hidden="true" />
      ) : (
        <Maximize2 aria-hidden="true" />
      )}
    </button>
  );
};

/** A key shortcut beside a format menu item, as the context menu shows it. */
const FormatShortcut = ({ binding }: { binding: string }) => (
  <kbd className="format-shortcut" aria-hidden="true">
    {shortcutLabel(binding)}
  </kbd>
);
