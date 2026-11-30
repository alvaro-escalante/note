import { Lock, Pin } from 'lucide-react';
import { memo, useLayoutEffect, useRef, useState } from 'react';
import type { NoteSummary, SearchHit } from './data/repository.js';
import { Snippet } from './snippet.js';
import { MoreButton } from './menu.js';
import type { NoteMenuTarget } from './note-menu.js';
import type { AttachmentService } from './attachments/service.js';
import { AttachmentImage } from './attachments/view.js';

type Row = NoteSummary | SearchHit;
const rowHeight = 64;
const overscan = 8;

const NoteRow = memo(function NoteRow({
  note,
  selected,
  menuOpen,
  openNote,
  setMenu,
  locked,
  attachments,
}: {
  note: Row;
  selected: boolean;
  menuOpen: boolean;
  openNote: (id: string) => void;
  setMenu: (target?: NoteMenuTarget) => void;
  locked: boolean;
  attachments?: AttachmentService;
}) {
  const title = note.title || 'Untitled note';
  const thumbnail = !locked && attachments ? note.thumbnail : undefined;
  return (
    <li
      data-note-id={note.id}
      aria-current={selected}
      onContextMenu={(event) => {
        event.preventDefault();
        const anchor =
          event.currentTarget.querySelector<HTMLButtonElement>(
            '.note-row-actions',
          );
        if (anchor)
          setMenu({
            id: note.id,
            anchor,
            source: 'list',
            point:
              event.clientX || event.clientY
                ? { x: event.clientX, y: event.clientY }
                : undefined,
          });
      }}
    >
      <button
        type="button"
        className="note-row"
        onClick={(event) => {
          event.currentTarget.focus({ preventScroll: true });
          openNote(note.id);
        }}
      >
        <strong>
          {note.pinned && <Pin aria-label="Pinned" />}
          {locked && <Lock role="img" aria-label="Locked on this device" />}
          {title}
        </strong>
        <span className="note-preview">
          <time dateTime={note.editedAt}>
            {new Date(note.editedAt).toLocaleDateString()}
          </time>
          <span>
            {'snippet' in note ? (
              <Snippet text={note.snippet} />
            ) : (
              note.preview || 'No additional text'
            )}
          </span>
        </span>
        {thumbnail && (
          <span className="note-row-thumb" aria-hidden="true">
            <AttachmentImage
              service={attachments!}
              className="note-row-thumb-image"
              item={{
                id: thumbnail.id,
                noteId: note.id,
                mime: thumbnail.mime,
                size: thumbnail.size,
                originalName: thumbnail.name,
              }}
            />
          </span>
        )}
      </button>
      <MoreButton
        className="note-row-actions"
        aria-label={`Actions for ${title}`}
        aria-haspopup="dialog"
        aria-expanded={menuOpen}
        onClick={(event) =>
          setMenu(
            menuOpen
              ? undefined
              : { id: note.id, anchor: event.currentTarget, source: 'list' },
          )
        }
      />
    </li>
  );
});

export const NoteRows = memo(function NoteRows({
  rows,
  label,
  virtual,
  selected,
  menu,
  openNote,
  setMenu,
  lockedNotes,
  attachments,
}: {
  rows: Row[];
  label?: string;
  virtual: boolean;
  selected?: string;
  menu?: string;
  openNote: (id: string) => void;
  setMenu: (target?: NoteMenuTarget) => void;
  lockedNotes: ReadonlySet<string>;
  attachments?: AttachmentService;
}) {
  const list = useRef<HTMLUListElement>(null);
  const [[first, last], setRange] = useState([0, 30]);
  useLayoutEffect(() => {
    const element = list.current;
    const pane = element?.closest('.note-list');
    if (!virtual || !element || !pane) return;
    const measure = () => {
      if (!pane.clientHeight) return;
      const top =
        pane.getBoundingClientRect().top - element.getBoundingClientRect().top;
      const start = Math.max(
        0,
        Math.min(rows.length, Math.floor(top / rowHeight) - overscan),
      );
      const end = Math.max(
        start,
        Math.min(
          rows.length,
          Math.ceil((top + pane.clientHeight) / rowHeight) + overscan,
        ),
      );
      setRange((old) =>
        old[0] === start && old[1] === end ? old : [start, end],
      );
    };
    measure();
    pane.addEventListener('scroll', measure, { passive: true });
    const resize =
      typeof ResizeObserver === 'function'
        ? new ResizeObserver(measure)
        : undefined;
    resize?.observe(pane);
    resize?.observe(element);
    return () => {
      pane.removeEventListener('scroll', measure);
      resize?.disconnect();
    };
  }, [virtual, rows.length]);
  if (!rows.length) return null;
  const spacer = (height: number) =>
    height > 0 && (
      <li className="note-row-spacer" style={{ height }} aria-hidden="true" />
    );
  return (
    <div className="note-section">
      {label && <h2>{label}</h2>}
      <ul
        ref={list}
        className="note-rows"
        aria-label={label}
        data-virtual={virtual}
        style={{ '--note-row-height': `${rowHeight}px` } as React.CSSProperties}
      >
        {virtual && spacer(first * rowHeight)}
        {(virtual ? rows.slice(first, last) : rows).map((note) => (
          <NoteRow
            key={note.id}
            note={note}
            selected={selected === note.id}
            menuOpen={menu === note.id}
            openNote={openNote}
            setMenu={setMenu}
            locked={lockedNotes.has(note.id)}
            attachments={attachments}
          />
        ))}
        {virtual &&
          spacer(Math.max(0, rows.length - Math.max(first, last)) * rowHeight)}
      </ul>
    </div>
  );
});
