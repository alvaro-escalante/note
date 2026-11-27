import { noteBody, type NoteBody } from '@notex/shared';
import { getMarkRange } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { EditorContent, useEditor, useEditorState } from '@tiptap/react';
import { NodeSelection, TextSelection, Selection } from '@tiptap/pm/state';
import {
  Ellipsis,
  Check,
  Code,
  Eye,
  Minus,
  Pencil,
  SquareCode,
  Table,
  TableProperties,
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
import { ToolbarPopover } from '../toolbar.js';
import { AddLinkIcon, ChecklistIcon } from './toolbar-icons.js';
import { hashBody } from '../data/localContent.js';
import type { Note, NoteSummary } from '../data/repository.js';
import { Drafts, sameBody } from './drafts.js';
import { extensions } from './extensions.js';
import { LinkDialog, noteLabel, type LinkTarget } from './link-dialog.js';
import { pasteMarkdown } from './markdown-paste.js';
import { cleanClipboard } from './sanitize-paste.js';
import { saveTiming } from '../data/save-config.js';
import {
  ATTACH_FILES_EVENT,
  takePendingFiles,
} from '../attachments/drop-overlay.js';
import { DraftNoteFooter, type SaveStatus } from './note-footer.js';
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

const textStyles = [
  ['Title', 1],
  ['Heading', 2],
  ['Subheading', 3],
  ['Body', null],
  ['Monostyled', null],
] as const;

function isTableNodeSelection(selection: Selection) {
  return (
    selection instanceof NodeSelection && selection.node.type.name === 'table'
  );
}

type LinkSelection = {
  from: number;
  to: number;
  doc: ProseMirrorNode;
  name: string;
  href: string;
  shortcut?: boolean;
};

export function NoteEditor({
  note,
  drafts,
  sortTasks,
  openNote,
  attachments,
  focusOnOpen,
  saveStatus = 'saved',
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
  backlinks?: NoteSummary[];
  retry?: () => void;
  scrollPositions?: Map<string, number>;
  locked?: boolean;
  menuOpen?: boolean;
  onNoteActions?: (anchor: HTMLButtonElement) => void;
  spelling?: SpellingSettings;
  onSpellingChange?: (next: SpellingSettings) => void;
}) {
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
  const [viewing, setViewing] = useState(false);
  const [editorMenu, setEditorMenu] = useState<EditorMenuTarget>();
  const closeEditorMenu = useCallback(() => setEditorMenu(undefined), []);
  const editable = !note.deletedAt && !viewing && !locked;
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
      ...extensions(() => sorted.current),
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
                    : 'Attachment could not be added.',
                ),
            }
          : undefined,
      ),
    ],
    content: initialBody,
    editable,
    editorProps: {
      attributes: {
        'aria-label': 'Note body',
        role: 'textbox',
        'aria-multiline': 'true',
        'aria-readonly': String(!editable),
      },
      handlePaste: pasteMarkdown,
      handleDOMEvents: {
        contextmenu: (view, event) => {
          // Shift keeps the browser's own menu.
          if (event.shiftKey) return false;
          event.preventDefault();
          const at = view.posAtCoords({
            left: event.clientX,
            top: event.clientY,
          });
          setEditorMenu({
            point: { x: event.clientX, y: event.clientY },
            flag: at ? misspellingAt(view.state, at.pos) : undefined,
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
    onUpdate: ({ editor }) => {
      lastEdit.current = Date.now();
      const doc = editor.state.doc;
      drafts.edit(note.id, () => bodyJSON(doc));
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
  const formatting = useEditorState({
    editor,
    selector: ({ editor }) => {
      if (!editor) return null;
      const style = textStyles.find(([label, level]) =>
        level
          ? editor.isActive('heading', { level })
          : editor.isActive('paragraph', {
              monostyled: label === 'Monostyled',
            }),
      )?.[0];
      const bullet = editor.isActive('bulletList');
      const dashed =
        bullet && editor.getAttributes('bulletList').dashed === true;
      return {
        style,
        active: {
          bold: editor.isActive('bold'),
          italic: editor.isActive('italic'),
          underline: editor.isActive('underline'),
          strike: editor.isActive('strike'),
          bulletList: bullet && !dashed,
          dashedList: dashed,
          orderedList: editor.isActive('orderedList'),
          blockquote: editor.isActive('blockquote'),
        },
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
  // Keep keyboard focus in the format popover while choosing items there.
  const focusChain = () =>
    document.activeElement?.closest('.toolbar-popover')
      ? editor.chain()
      : editor.chain().focus();
  const setParagraphStyle = (monostyled: boolean) =>
    focusChain()
      .setParagraph()
      .updateAttributes('paragraph', { monostyled })
      .run();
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
  ) => (
    <button
      type="button"
      key={label}
      aria-label={label}
      aria-pressed={!!pressed}
      onMouseDown={(event) => event.preventDefault()}
      onClick={run}
    >
      {label}
    </button>
  );
  const toolbar = !note.deletedAt && (
    <div
      className="editor-toolbar"
      role="group"
      aria-label="Note editing tools"
    >
      {editable && (
        <>
          <div className="toolbar-group" role="group" aria-label="Formatting">
            <ToolbarPopover
              label="Text formatting"
              icon={
                <span className="toolbar-aa" aria-hidden="true">
                  Aɑ
                </span>
              }
              persistent
              onDismiss={() => editor.view.focus()}
            >
              <div
                className="format-styles"
                role="group"
                aria-label="Text style"
              >
                {textStyles.map(([label, level]) => (
                  <button
                    type="button"
                    key={label}
                    aria-pressed={formatting?.style === label}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => {
                      if (level) focusChain().setHeading({ level }).run();
                      else setParagraphStyle(label === 'Monostyled');
                    }}
                  >
                    {formatting?.style === label && (
                      <Check aria-hidden="true" />
                    )}
                    <span>{label}</span>
                  </button>
                ))}
              </div>
              <div
                className="format-marks"
                role="group"
                aria-label="Text marks"
              >
                {formatItem('Bold', formatting?.active.bold, () =>
                  focusChain().toggleBold().run(),
                )}
                {formatItem('Italic', formatting?.active.italic, () =>
                  focusChain().toggleItalic().run(),
                )}
                {formatItem('Underline', formatting?.active.underline, () =>
                  focusChain().toggleUnderline().run(),
                )}
                {formatItem('Strikethrough', formatting?.active.strike, () =>
                  focusChain().toggleStrike().run(),
                )}
              </div>
              <div
                className="format-lists"
                role="group"
                aria-label="Lists and quote"
              >
                {formatItem(
                  'Bulleted list',
                  formatting?.active.bulletList,
                  () =>
                    focusChain()
                      .toggleBulletList()
                      .updateAttributes('bulletList', { dashed: false })
                      .run(),
                )}
                {formatItem('Dashed list', formatting?.active.dashedList, () =>
                  focusChain()
                    .toggleBulletList()
                    .updateAttributes('bulletList', { dashed: true })
                    .run(),
                )}
                {formatItem(
                  'Numbered list',
                  formatting?.active.orderedList,
                  () => focusChain().toggleOrderedList().run(),
                )}
                {formatItem('Block quote', formatting?.active.blockquote, () =>
                  focusChain().toggleBlockquote().run(),
                )}
              </div>
            </ToolbarPopover>
            {command(
              'Checklist',
              () => editor.chain().focus().toggleTaskList().run(),
              <ChecklistIcon />,
            )}
            {command(
              'Table',
              () =>
                editor
                  .chain()
                  .focus()
                  .insertTable({ rows: 3, cols: 3, withHeaderRow: true })
                  .run(),
              <Table aria-hidden="true" />,
            )}
            <ToolbarPopover
              label="Table operations"
              icon={<TableProperties aria-hidden="true" />}
              closeOnAction
            >
              {command('Add row', () =>
                editor.chain().focus().addRowAfter().run(),
              )}
              {command('Add column', () =>
                editor.chain().focus().addColumnAfter().run(),
              )}
              {command('Remove row', () =>
                editor.chain().focus().deleteRow().run(),
              )}
              {command('Remove column', () =>
                editor.chain().focus().deleteColumn().run(),
              )}
              {formatting?.canRemoveTable &&
                command('Remove table', removeTable)}
            </ToolbarPopover>
            {formatting?.canRemoveTable &&
              command(
                'Remove current table',
                removeTable,
                <Trash2 aria-hidden="true" />,
              )}
          </div>
          <div
            className="toolbar-group"
            role="group"
            aria-label="Links and attachments"
          >
            {command('Add Link', openLink, <AddLinkIcon />)}
            {attachments && <AttachmentPicker editor={editor} />}
          </div>
          <div
            className="toolbar-group"
            role="group"
            aria-label="Rule and code"
          >
            {command(
              'Rule',
              () => editor.chain().focus().setHorizontalRule().run(),
              <Minus aria-hidden="true" />,
            )}
            {command(
              'Monostyled paragraph',
              () => setParagraphStyle(formatting?.style !== 'Monostyled'),
              <Code aria-hidden="true" />,
            )}
            {command(
              'Code block',
              () =>
                editor
                  .chain()
                  .focus()
                  .toggleNode('codeBlock', 'paragraph')
                  .run(),
              <SquareCode aria-hidden="true" />,
            )}
          </div>
        </>
      )}
      {!locked && (
        <button
          type="button"
          className="toolbar-icon note-view-toggle"
          aria-label={viewing ? 'Edit note' : 'View note'}
          title={viewing ? 'Edit note' : 'View note'}
          onClick={() => setViewing(!viewing)}
        >
          {viewing ? <Pencil aria-hidden="true" /> : <Eye aria-hidden="true" />}
        </button>
      )}
      {locked && <span className="note-lock-label">Locked on this device</span>}
      {onNoteActions && (
        <button
          type="button"
          className="toolbar-icon editor-note-actions"
          aria-label="Note actions"
          aria-haspopup="dialog"
          aria-expanded={menuOpen}
          onClick={(event) => onNoteActions(event.currentTarget)}
        >
          <Ellipsis aria-hidden="true" />
        </button>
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
          A newer edit won. Your submitted text is in revision history.
        </div>
      )}
      {linkSelection && editable && (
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
        {spelling.enabled && !noteChecked && (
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
                Check This Note
              </button>
            )}
          </p>
        )}
        <EditorContent editor={editor} className="editor-content" />
      </div>
      {editorMenu && (
        <EditorMenu
          editor={editor}
          target={editorMenu}
          spelling={spelling}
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
        backlinks={backlinks}
        openNote={openNote}
        retry={retry ?? (() => void drafts.flush(note.id))}
      />
    </div>
  );
}
