import { Ellipsis, Pin } from 'lucide-react';
import { memo, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { NoteSummary, SearchHit } from './data/repository.js';
import { Snippet } from './snippet.js';

type Row = NoteSummary | SearchHit;
const rowHeight = 64;
const overscan = 8;

const NoteRow = memo(function NoteRow({
  note,
  selected,
  menuOpen,
  openNote,
  setMenu,
  actions,
}: {
  note: Row;
  selected: boolean;
  menuOpen: boolean;
  openNote: (id: string) => void;
  setMenu: (id: string | undefined) => void;
  actions?: ReactNode;
}) {
  const title = note.title || 'Untitled note';
  return (
    <li
      aria-current={selected}
      onContextMenu={(event) => {
        event.preventDefault();
        setMenu(note.id);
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
      </button>
      <button
        className="note-row-actions"
        aria-label={`Actions for ${title}`}
        aria-expanded={menuOpen}
        onClick={() => setMenu(menuOpen ? undefined : note.id)}
      >
        <Ellipsis aria-hidden="true" />
      </button>
      {menuOpen && <div className="row-actions">{actions}</div>}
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
  actions,
}: {
  rows: Row[];
  label?: string;
  virtual: boolean;
  selected?: string;
  menu?: string;
  openNote: (id: string) => void;
  setMenu: (id: string | undefined) => void;
  actions?: ReactNode;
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
            actions={menu === note.id ? actions : undefined}
          />
        ))}
        {virtual &&
          spacer(Math.max(0, rows.length - Math.max(first, last)) * rowHeight)}
      </ul>
    </div>
  );
});
