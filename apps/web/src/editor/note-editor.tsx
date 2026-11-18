import { noteBody, type NoteBody } from '@notex/shared';
import { useQuery } from '@tanstack/react-query';
import { EditorContent, useEditor } from '@tiptap/react';
import { TextSelection } from '@tiptap/pm/state';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useRepository } from '../data/context.js';
import type { Note, NoteSummary } from '../data/repository.js';
import { Drafts, sameBody } from './drafts.js';
import { extensions } from './extensions.js';
import {
  AttachmentPicker,
  attachmentExtension,
  type AttachmentService,
} from '../attachments/index.js';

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
}: {
  note: Note;
  drafts: Drafts;
  sortTasks: boolean;
  openNote: (id: string) => void;
  attachments?: AttachmentService;
}) {
  const repo = useRepository();
  const draft = useSyncExternalStore(drafts.subscribe, () =>
    drafts.get(note.id),
  );
  const sorted = useRef(sortTasks);
  sorted.current = sortTasks;
  const navigate = useRef(openNote);
  navigate.current = openNote;
  const [popup, setPopup] = useState<{ from: number; to: number }>();
  const [text, setText] = useState('');
  const [url, setUrl] = useState<string>();
  const [attachmentError, setAttachmentError] = useState('');
  const anchor = useRef<HTMLInputElement>(null);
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
    content: draft.pending?.body ?? note.body,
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
      const body = noteBody.parse(editor.getJSON());
      drafts.edit(note.id, body);
      const { $from, empty } = editor.state.selection;
      if (
        empty &&
        !$from.parent.type.spec.code &&
        $from.parent.textBetween(0, $from.parentOffset).endsWith('>>')
      ) {
        setText('');
        setPopup({ from: $from.pos - 2, to: $from.pos });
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
    if (!editor || draft.pending) return;
    const next = note.body;
    const current = noteBody.parse(editor.getJSON());
    if (!sameBody(current, next)) {
      const { anchor, head } = editor.state.selection;
      editor.commands.setContent(next, { emitUpdate: false });
      const max = editor.state.doc.content.size;
      editor.commands.command(({ tr }) => {
        const at = tr.doc.resolve(Math.min(anchor, max));
        const end = tr.doc.resolve(Math.min(head, max));
        tr.setSelection(TextSelection.between(at, end));
        return true;
      });
    }
  }, [editor, draft.pending, note.body]);
  if (!editor) return null;
  const choose = (choice: NoteSummary) => {
    if (!popup) return;
    if (
      popup.to <= editor.state.doc.content.size &&
      editor.state.doc.textBetween(popup.from, popup.to) === '>>'
    ) {
      insertNoteLink(editor, popup, choice);
    }
    setPopup(undefined);
  };
  const choices =
    results.data?.filter((choice) => choice.id !== note.id).slice(0, 10) ?? [];
  const command = (label: string, run: () => boolean) => (
    <button
      type="button"
      key={label}
      onMouseDown={(event) => event.preventDefault()}
      onClick={run}
    >
      {label}
    </button>
  );
  return (
    <div className="document-frame">
      {attachments && !note.deletedAt && <AttachmentPicker editor={editor} />}
      {attachmentError && (
        <p className="notice" role="alert">
          {attachmentError}
        </p>
      )}
      {!note.deletedAt && (
        <div className="format-bar" aria-label="Formatting">
          <select
            aria-label="Text style"
            value=""
            onChange={(event) => {
              const value = event.currentTarget.value;
              const chain = editor.chain().focus();
              if (
                value === 'title' ||
                value === 'heading' ||
                value === 'subheading'
              )
                chain
                  .setHeading({
                    level: value === 'title' ? 1 : value === 'heading' ? 2 : 3,
                  })
                  .run();
              else
                chain
                  .setParagraph()
                  .updateAttributes('paragraph', {
                    monostyled: value === 'mono',
                  })
                  .run();
            }}
          >
            <option value="" disabled>
              Text style
            </option>
            <option value="title">Title</option>
            <option value="heading">Heading</option>
            <option value="subheading">Subheading</option>
            <option value="body">Body</option>
            <option value="mono">Monostyled</option>
          </select>
          {command('Bold', () => editor.chain().focus().toggleBold().run())}
          {command('Italic', () => editor.chain().focus().toggleItalic().run())}
          {command('Underline', () =>
            editor.chain().focus().toggleUnderline().run(),
          )}
          {command('Strike', () => editor.chain().focus().toggleStrike().run())}
          {command('Bullets', () =>
            editor
              .chain()
              .focus()
              .toggleBulletList()
              .updateAttributes('bulletList', { dashed: false })
              .run(),
          )}
          {command('Dashes', () =>
            editor
              .chain()
              .focus()
              .toggleBulletList()
              .updateAttributes('bulletList', { dashed: true })
              .run(),
          )}
          {command('Numbered', () =>
            editor.chain().focus().toggleOrderedList().run(),
          )}
          {command('Checklist', () =>
            editor.chain().focus().toggleTaskList().run(),
          )}
          {command('Quote', () =>
            editor.chain().focus().toggleBlockquote().run(),
          )}
          {command('Rule', () =>
            editor.chain().focus().setHorizontalRule().run(),
          )}
          {command('Inline code', () =>
            editor.chain().focus().toggleCode().run(),
          )}
          {command('Code block', () =>
            editor.chain().focus().toggleNode('codeBlock', 'paragraph').run(),
          )}
          <button
            type="button"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => setUrl(editor.getAttributes('link').href ?? '')}
          >
            Link
          </button>
          {command('Table', () =>
            editor
              .chain()
              .focus()
              .insertTable({ rows: 3, cols: 3, withHeaderRow: true })
              .run(),
          )}
          <select
            aria-label="Table operations"
            value=""
            onChange={(event) => {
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
        </div>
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
      <EditorContent editor={editor} className="editor-content" />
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
