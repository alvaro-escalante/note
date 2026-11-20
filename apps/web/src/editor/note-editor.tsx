import { noteBody, type NoteBody } from '@notex/shared';
import { useQuery } from '@tanstack/react-query';
import { EditorContent, useEditor } from '@tiptap/react';
import { TextSelection } from '@tiptap/pm/state';
import { Ellipsis, Link2, ListTodo, Table2 } from 'lucide-react';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { ToolbarPopover } from '../toolbar.js';
import { useRepository } from '../data/context.js';
import { hashBody } from '../data/localContent.js';
import type { Note, NoteSummary } from '../data/repository.js';
import { Drafts, sameBody } from './drafts.js';
import { extensions } from './extensions.js';
import {
  AttachmentPicker,
  attachmentExtension,
  type AttachmentService,
} from '../attachments/index.js';

const typingIdleMs = 2000;
const noteDate = new Intl.DateTimeFormat(undefined, {
  dateStyle: 'long',
  timeStyle: 'short',
});

export function insertNoteLink(
  editor: NonNullable<ReturnType<typeof useEditor>>,
  range: { from: number; to: number },
  note: Pick<NoteSummary, 'id' | 'title'>,
) {
  return editor
    .chain()
    .focus()
    .insertContentAt(range, [
      {
        type: 'noteLink',
        attrs: { noteId: note.id, label: note.title || 'Untitled note' },
      },
      { type: 'text', text: ' ' },
    ])
    .run();
}

export function NoteEditor({
  note,
  drafts,
  sortTasks,
  openNote,
  attachments,
  focusOnOpen,
  toolbarHost,
}: {
  note: Note;
  drafts: Drafts;
  sortTasks: boolean;
  openNote: (id: string) => void;
  attachments?: AttachmentService;
  focusOnOpen?: boolean;
  toolbarHost?: HTMLDivElement | null;
}) {
  const repo = useRepository();
  const draft = useSyncExternalStore(drafts.subscribe, () =>
    drafts.get(note.id),
  );
  const sorted = useRef(sortTasks);
  sorted.current = sortTasks;
  const navigate = useRef(openNote);
  navigate.current = openNote;
  const [popup, setPopup] = useState<{
    from: number;
    to: number;
    shortcut?: boolean;
  }>();
  const [text, setText] = useState('');
  const [url, setUrl] = useState<string>();
  const [attachmentError, setAttachmentError] = useState('');
  const anchor = useRef<HTMLInputElement>(null);
  // The workspace keys this editor subtree by note id, not by revision.
  const [initialBody] = useState(() => draft.pending?.body ?? note.body);
  const lastIncoming = useRef(note.body);
  const lastConflict = useRef<NoteBody | undefined>(undefined);
  const lastEdit = useRef(-Infinity);
  const editor = useEditor({
    extensions: [
      ...extensions(() => sorted.current),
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
    editable: !note.deletedAt,
    editorProps: {
      attributes: {
        'aria-label': 'Note body',
        role: 'textbox',
        'aria-multiline': 'true',
      },
      handleClick: (_view, _pos, event) => {
        const link =
          event.target instanceof Element
            ? event.target.closest<HTMLElement>('[data-note-id]')
            : null;
        if (!link?.dataset.noteId) {
          const external =
            event.target instanceof Element
              ? event.target.closest<HTMLAnchorElement>('a[href]')
              : null;
          if (!external || (!event.metaKey && !event.ctrlKey && _view.editable))
            return false;
          if (
            !['http:', 'https:', 'mailto:', 'tel:'].includes(external.protocol)
          )
            return true;
          event.preventDefault();
          window.open(external.href, '_blank', 'noopener,noreferrer');
          return true;
        }
        event.preventDefault();
        navigate.current(link.dataset.noteId);
        return true;
      },
    },
    onUpdate: ({ editor }) => {
      lastEdit.current = Date.now();
      const body = noteBody.parse(editor.getJSON());
      // Only queue the draft here; persistence runs outside the transaction.
      drafts.edit(note.id, body);
      const { $from, empty } = editor.state.selection;
      if (
        empty &&
        !$from.parent.type.spec.code &&
        $from.parent.textBetween(0, $from.parentOffset).endsWith('>>')
      ) {
        setText('');
        setPopup({ from: $from.pos - 2, to: $from.pos, shortcut: true });
      } else setPopup(undefined);
    },
  });
  const results = useQuery({
    queryKey: ['link-picker', text.trim()],
    enabled: !!popup,
    queryFn: () => (text.trim() ? repo.search(text.trim()) : repo.notes()),
  });
  useEffect(() => {
    if (popup) anchor.current?.focus();
  }, [popup]);
  useEffect(() => {
    editor?.setEditable(!note.deletedAt, false);
  }, [editor, note.deletedAt]);
  useEffect(() => {
    if (focusOnOpen) editor?.commands.focus('start');
  }, [editor, focusOnOpen]);
  useEffect(() => {
    const conflict = draft.conflictBody;
    const confirmedConflict =
      conflict &&
      conflict !== lastConflict.current &&
      sameBody(conflict, note.body);
    if (
      !editor ||
      draft.pending ||
      (!confirmedConflict && sameBody(lastIncoming.current, note.body))
    )
      return;
    const next = note.body;
    const doc = editor.schema.nodeFromJSON(next);
    const accept = () => {
      lastIncoming.current = next;
      lastConflict.current = conflict;
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    let cancelled = false;
    const apply = async () => {
      clearTimeout(timer);
      if (cancelled || editor.isDestroyed || drafts.get(note.id).pending)
        return;
      const current = editor.state.doc;
      if (current.eq(doc)) {
        accept();
        return;
      }
      const delay = lastEdit.current + typingIdleMs - Date.now();
      if (editor.view.composing || (editor.isFocused && delay > 0)) {
        timer = setTimeout(() => void apply(), Math.max(delay, 50));
        return;
      }
      let isEcho = false;
      if (note.bodyHash && globalThis.crypto?.subtle) {
        try {
          isEcho =
            (await hashBody(noteBody.parse(current.toJSON()))) ===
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
      const start = current.content.findDiffStart(doc.content) ?? 0;
      const end = current.content.findDiffEnd(doc.content);
      const overlap = Math.max(0, start - Math.min(end?.a ?? 0, end?.b ?? 0));
      const patch = state.tr.replace(
        start,
        (end?.a ?? current.content.size) + overlap,
        doc.slice(start, (end?.b ?? doc.content.size) + overlap),
      );
      // Some structural changes cannot be represented by the minimal slice.
      const tr = patch.doc.eq(doc)
        ? patch
        : state.tr.replaceWith(0, current.content.size, doc.content);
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
      setPopup(undefined);
    };
    const reconcile = () => void apply();
    reconcile();
    editor.on('blur', reconcile);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      editor.off('blur', reconcile);
    };
  }, [
    editor,
    drafts,
    draft.pending,
    draft.conflictBody,
    note.id,
    note.body,
    note.bodyHash,
  ]);
  if (!editor) return null;
  const choose = (choice: NoteSummary) => {
    if (!popup) return;
    if (
      popup.to <= editor.state.doc.content.size &&
      (!popup.shortcut ||
        editor.state.doc.textBetween(popup.from, popup.to) === '>>')
    ) {
      insertNoteLink(editor, popup, choice);
    }
    setPopup(undefined);
  };
  const choices =
    results.data?.filter((choice) => choice.id !== note.id).slice(0, 10) ?? [];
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
  const toolbar = !note.deletedAt && (
    <>
      <div className="toolbar-group" role="group" aria-label="Formatting">
        <ToolbarPopover
          label="Text formatting"
          icon={<span aria-hidden="true">Aa</span>}
          closeOnAction
        >
          <div className="format-styles" role="group" aria-label="Text style">
            {(
              [
                ['Title', 1],
                ['Heading', 2],
                ['Subheading', 3],
                ['Body', null],
                ['Monostyled', null],
              ] as const
            ).map(([label, level]) =>
              command(label, () => {
                const chain = editor.chain().focus();
                return level
                  ? chain.setHeading({ level }).run()
                  : chain
                      .setParagraph()
                      .updateAttributes('paragraph', {
                        monostyled: label === 'Monostyled',
                      })
                      .run();
              }),
            )}
          </div>
          <div className="format-marks" role="group" aria-label="Text marks">
            {command('Bold', () => editor.chain().focus().toggleBold().run())}
            {command('Italic', () =>
              editor.chain().focus().toggleItalic().run(),
            )}
            {command('Underline', () =>
              editor.chain().focus().toggleUnderline().run(),
            )}
            {command('Strikethrough', () =>
              editor.chain().focus().toggleStrike().run(),
            )}
          </div>
          <div
            className="format-lists"
            role="group"
            aria-label="Lists and quote"
          >
            {command('Bulleted list', () =>
              editor
                .chain()
                .focus()
                .toggleBulletList()
                .updateAttributes('bulletList', { dashed: false })
                .run(),
            )}
            {command('Dashed list', () =>
              editor
                .chain()
                .focus()
                .toggleBulletList()
                .updateAttributes('bulletList', { dashed: true })
                .run(),
            )}
            {command('Numbered list', () =>
              editor.chain().focus().toggleOrderedList().run(),
            )}
            {command('Block quote', () =>
              editor.chain().focus().toggleBlockquote().run(),
            )}
          </div>
        </ToolbarPopover>
        {command(
          'Checklist',
          () => editor.chain().focus().toggleTaskList().run(),
          <ListTodo aria-hidden="true" />,
        )}
        {command(
          'Table',
          () =>
            editor
              .chain()
              .focus()
              .insertTable({ rows: 3, cols: 3, withHeaderRow: true })
              .run(),
          <Table2 aria-hidden="true" />,
        )}
      </div>
      <div
        className="toolbar-group"
        role="group"
        aria-label="Links and attachments"
      >
        <ToolbarPopover
          label="Links"
          icon={<Link2 aria-hidden="true" />}
          closeOnAction
        >
          <button
            type="button"
            onClick={() => {
              const { to } = editor.state.selection;
              setText('');
              setPopup({ from: to, to });
            }}
          >
            Link to note
          </button>
          <button
            type="button"
            onClick={() => setUrl(editor.getAttributes('link').href ?? '')}
          >
            Web link
          </button>
        </ToolbarPopover>
        {attachments && <AttachmentPicker editor={editor} />}
      </div>
      <div className="toolbar-group">
        <ToolbarPopover
          label="More editing options"
          icon={<Ellipsis aria-hidden="true" />}
          closeOnAction
        >
          {command('Rule', () =>
            editor.chain().focus().setHorizontalRule().run(),
          )}
          {command('Inline code', () =>
            editor.chain().focus().toggleCode().run(),
          )}
          {command('Code block', () =>
            editor.chain().focus().toggleNode('codeBlock', 'paragraph').run(),
          )}
          <select
            aria-label="Table operations"
            value=""
            onChange={(event) => {
              event.currentTarget
                .closest<HTMLElement>('[popover]')
                ?.hidePopover();
              const chain = editor.chain().focus();
              switch (event.currentTarget.value) {
                case 'row':
                  chain.addRowAfter().run();
                  break;
                case 'column':
                  chain.addColumnAfter().run();
                  break;
                case 'remove-row':
                  chain.deleteRow().run();
                  break;
                case 'remove-column':
                  chain.deleteColumn().run();
                  break;
                case 'remove-table':
                  chain.deleteTable().run();
                  break;
              }
            }}
          >
            <option value="" disabled>
              Table operations
            </option>
            <option value="row">Add row</option>
            <option value="column">Add column</option>
            <option value="remove-row">Remove row</option>
            <option value="remove-column">Remove column</option>
            <option value="remove-table">Remove table</option>
          </select>
        </ToolbarPopover>
      </div>
    </>
  );
  return (
    <div className="document-frame">
      {toolbarHost ? createPortal(toolbar, toolbarHost) : toolbar}
      {attachmentError && (
        <p className="notice" role="alert">
          {attachmentError}
        </p>
      )}
      {url !== undefined && (
        <form
          className="inline-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (url.trim())
              editor
                .chain()
                .focus()
                .extendMarkRange('link')
                .setLink({ href: url.trim() })
                .run();
            else
              editor.chain().focus().extendMarkRange('link').unsetLink().run();
            setUrl(undefined);
          }}
        >
          <input
            aria-label="Link URL"
            type="url"
            value={url}
            onChange={(event) => setUrl(event.target.value)}
          />
          <button>Apply</button>
          <button type="button" onClick={() => setUrl(undefined)}>
            Cancel
          </button>
        </form>
      )}
      {draft.status === 'error' && (
        <div className="notice" role="alert">
          Unsaved text is still in this tab. {draft.error}{' '}
          <button onClick={() => void drafts.flush(note.id)}>Retry now</button>
        </div>
      )}
      {draft.conflict && (
        <div className="notice" role="status">
          A newer edit won. Your submitted text is in revision history.
        </div>
      )}
      <header className="editor-date">
        <time dateTime={note.editedAt}>
          {noteDate.format(new Date(note.editedAt))}
        </time>
      </header>
      {popup && (
        <div
          className="link-picker"
          role="dialog"
          aria-label="Link to note"
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              setPopup(undefined);
              editor.commands.focus();
            }
            if (
              event.key === 'Enter' &&
              event.target === anchor.current &&
              choices[0]
            ) {
              event.preventDefault();
              choose(choices[0]);
            }
          }}
        >
          <input
            ref={anchor}
            placeholder="Find a note..."
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
          {results.isError && <p role="alert">Could not load notes.</p>}
          {!results.isPending && !choices.length && !results.isError && (
            <p>No matching notes.</p>
          )}
          {choices.map((choice) => (
            <button key={choice.id} onClick={() => choose(choice)}>
              {choice.title || 'Untitled note'}
            </button>
          ))}
        </div>
      )}
      <EditorContent editor={editor} className="editor-content" />
      <div className="save-status" role="status">
        {note.deletedAt
          ? 'Recently deleted'
          : draft.status === 'saving'
            ? 'Saving...'
            : draft.status === 'error'
              ? 'Not saved'
              : 'Saved'}
      </div>
    </div>
  );
}

export const emptyBody: NoteBody = {
  type: 'doc',
  content: [{ type: 'paragraph' }],
};
