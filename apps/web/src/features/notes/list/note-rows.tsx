import { Check, Folder as FolderIcon, Menu, Pin } from 'lucide-react';
import {
  memo,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import type { NoteSummary, SearchHit } from '../../../data/repository.js';
import { Snippet } from './snippet.js';
import { MoreButton } from '../../../shared/menu/menu.js';
import type { NoteMenuTarget } from '../menu/note-menu.js';
import type { AttachmentService } from '../../attachments/service.js';
import { AttachmentImage } from '../../attachments/view.js';
import { t } from '../../../shared/i18n/i18n.js';
import { LockIcon } from '../../lock/lock-icon.js';
import { PencilIcon } from '../pencil-icon.js';
import { lockSession } from '../../lock/session.js';
import { useRowReorder } from './hooks/use-row-reorder.js';
import { dragOffset } from './row-drag.js';

/** A locked note's padlock: open while its text is showing. */
const RowLock = ({ id }: { id: string }) => {
  const open = useSyncExternalStore(
    lockSession.subscribe,
    () => lockSession.shown() === id,
  );
  return <LockIcon open={open} label={open ? t('Unlocked') : t('Locked')} />;
};

type Row = NoteSummary | SearchHit;
/** Where a clicked pill leads. */
export type PillScope = { kind: 'folder' | 'tag'; id: string };
type OpenPill = (scope: PillScope, noteId: string) => void;
const baseRowHeight = 64;
/** Pill line: 18px pills plus the row gap. */
const pillLineHeight = 22;
const overscan = 8;
const maxTags = 2;

/** Names for the folder and tag pills, read from summaries only. */
export type RowPills = {
  folders: ReadonlyMap<string, string>;
  tags: ReadonlyMap<string, string>;
  /** False in a folder's own view: the folder pill would repeat it. */
  showFolder: boolean;
};

export const rowPills = (note: NoteSummary, pills: RowPills) => {
  const folder =
    pills.showFolder && note.folderId
      ? pills.folders.get(note.folderId)
      : undefined;
  const tags = note.tagIds.flatMap((id) => {
    const name = pills.tags.get(id);
    return name === undefined ? [] : [name];
  });
  return {
    folder,
    tags: tags.slice(0, maxTags),
    more: Math.max(0, tags.length - maxTags),
  };
};

const Pills = ({ note, pills }: { note: NoteSummary; pills: RowPills }) => {
  const { folder, tags, more } = rowPills(note, pills);
  // The same order as the names in `tags`.
  const tagIds = note.tagIds.filter((id) => pills.tags.has(id));
  return (
    <span className="note-pills">
      {folder !== undefined && (
        <span
          className="note-pill"
          title={folder}
          data-pill="folder"
          data-pill-id={note.folderId}
        >
          <FolderIcon aria-hidden="true" />
          <span className="note-pill-text">{folder}</span>
        </span>
      )}
      {tags.map((name, index) => (
        <span
          key={tagIds[index]}
          className="note-pill"
          title={`#${name}`}
          data-pill="tag"
          data-pill-id={tagIds[index]}
        >
          <span className="note-pill-text">#{name}</span>
        </span>
      ))}
      {more > 0 && (
        <span className="note-pill" aria-label={`${more} more tags`}>
          +{more}
        </span>
      )}
    </span>
  );
};

const hasPills = (note: NoteSummary, pills: RowPills) => {
  const { folder, tags } = rowPills(note, pills);
  return folder !== undefined || tags.length > 0;
};

const NoteRow = memo(function NoteRow({
  note,
  selected,
  menuOpen,
  openNote,
  openPill,
  setMenu,
  locked,
  attachments,
  pills,
  picked = false,
  selecting = false,
  pick,
  index,
  offset = 0,
  dragging = false,
  press,
  swallowClick,
  touchPress,
}: {
  note: Row;
  selected: boolean;
  menuOpen: boolean;
  openNote: (id: string) => void;
  openPill?: OpenPill;
  setMenu: (target?: NoteMenuTarget) => void;
  locked: boolean;
  /** In the multi-selection. */
  picked?: boolean;
  /** Phone selection mode: taps toggle and rows show a checkbox. */
  selecting?: boolean;
  pick?: (id: string, mode: 'toggle' | 'range') => void;
  attachments?: AttachmentService;
  /** Set when the list reserves a pill line for every row. */
  pills?: RowPills;
  /** Place in its section, for dragging. */
  index: number;
  /** Shift while a row is dragged. */
  offset?: number;
  dragging?: boolean;
  /** Mouse drag or touch hold: reorders, or (touch) picks. */
  press: (event: React.PointerEvent, id: string, index: number) => void;
  swallowClick: () => boolean;
  touchPress: () => boolean;
}) {
  const title = note.title || t('Untitled note');
  const thumbnail = !locked && attachments ? note.thumbnail : undefined;
  return (
    <li
      data-note-id={note.id}
      data-picked={picked}
      data-dragging={dragging || undefined}
      aria-current={selected}
      style={offset ? { transform: `translateY(${offset}px)` } : undefined}
      onContextMenu={(event) => {
        event.preventDefault();
        // A touch hold lifts or picks the row; only a real right-click
        // (or a hold where neither applies) opens the menu.
        if (touchPress()) return;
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
        aria-pressed={selecting || picked ? picked : undefined}
        onPointerDown={(event) => press(event, note.id, index)}
        onClick={(event) => {
          if (swallowClick()) return;
          event.currentTarget.focus({ preventScroll: true });
          if (pick && (event.metaKey || event.ctrlKey || selecting))
            pick(note.id, 'toggle');
          else if (pick && event.shiftKey) pick(note.id, 'range');
          else {
            const pill = (event.target as Element).closest<HTMLElement>(
              '[data-pill]',
            );
            if (pill && openPill) {
              const kind = pill.dataset.pill as PillScope['kind'];
              openPill({ kind, id: pill.dataset.pillId! }, note.id);
            } else openNote(note.id);
          }
        }}
      >
        {selecting && (
          <span
            className="note-row-check"
            data-checked={picked}
            aria-hidden="true"
          >
            {picked && <Check />}
          </span>
        )}
        <strong>
          {note.pinned && (
            <Pin className="pin-icon" data-pinned aria-label={t('Pinned')} />
          )}
          {note.locked && <RowLock id={note.id} />}
          {locked && <PencilIcon off label={t('Read only on this device')} />}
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
              note.preview || (note.locked ? 'Locked' : t('No additional text'))
            )}
          </span>
        </span>
        {pills && <Pills note={note} pills={pills} />}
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
      {dragging ? (
        // Held or dragged: the reorder handle in place of the ••• button.
        <span
          className="toolbar-icon note-row-actions note-row-reorder"
          aria-hidden="true"
        >
          <Menu />
        </span>
      ) : (
        <MoreButton
          className="note-row-actions"
          aria-label={t('Actions for {name}', { name: title })}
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
      )}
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
  openPill,
  setMenu,
  lockedNotes,
  attachments,
  pills,
  picked,
  selecting,
  pick,
  reveal,
  reorder,
}: {
  rows: Row[];
  label?: string;
  virtual: boolean;
  selected?: string;
  menu?: string;
  openNote: (id: string) => void;
  openPill?: OpenPill;
  setMenu: (target?: NoteMenuTarget) => void;
  lockedNotes: ReadonlySet<string>;
  attachments?: AttachmentService;
  pills?: RowPills;
  picked?: ReadonlySet<string>;
  selecting?: boolean;
  pick?: (id: string, mode: 'toggle' | 'range') => void;
  /** A note to scroll into view once it is among these rows. */
  reveal?: string;
  /** Set where dragging reorders these rows (manual order). */
  reorder?: (id: string, from: number, to: number) => void;
}) {
  const list = useRef<HTMLUListElement>(null);
  const { drag, pointerDown, swallowClick, touchPress } = useRowReorder({
    list,
    count: rows.length,
    enabled: !!reorder && !selecting,
    move: (id, from, to) => reorder?.(id, from, to),
    hold: pick && ((id) => pick(id, 'toggle')),
  });
  // Every row reserves the pill line when any row has a pill, so heights
  // stay equal and stable while tags or folders change.
  const shownPills = useMemo(
    () =>
      pills && rows.some((note) => hasPills(note, pills)) ? pills : undefined,
    [pills, rows],
  );
  const rowHeight = baseRowHeight + (shownPills ? pillLineHeight : 0);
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
  }, [virtual, rows.length, rowHeight]);
  // Scroll the column to a note opened from elsewhere (Attachments). Rows
  // have one height, so this works for virtual rows not rendered yet.
  useLayoutEffect(() => {
    const element = list.current;
    const pane = element?.closest('.note-list');
    const index = reveal ? rows.findIndex((note) => note.id === reveal) : -1;
    if (!element || !pane || index < 0) return;
    const top =
      element.getBoundingClientRect().top -
      pane.getBoundingClientRect().top +
      pane.scrollTop +
      index * rowHeight;
    if (
      top < pane.scrollTop ||
      top + rowHeight > pane.scrollTop + pane.clientHeight
    )
      pane.scrollTop = top - (pane.clientHeight - rowHeight) / 2;
  }, [reveal, rows, rowHeight]);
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
        data-pills={!!shownPills}
        data-reordering={drag ? true : undefined}
        style={{ '--note-row-height': `${rowHeight}px` } as React.CSSProperties}
      >
        {virtual && spacer(first * rowHeight)}
        {(virtual ? rows.slice(first, last) : rows).map((note, at) => (
          <NoteRow
            key={note.id}
            index={virtual ? first + at : at}
            offset={dragOffset(drag, virtual ? first + at : at)}
            dragging={drag?.id === note.id}
            press={pointerDown}
            swallowClick={swallowClick}
            touchPress={touchPress}
            note={note}
            selected={selected === note.id}
            menuOpen={menu === note.id}
            openNote={openNote}
            openPill={openPill}
            setMenu={setMenu}
            locked={lockedNotes.has(note.id)}
            attachments={attachments}
            pills={shownPills}
            picked={picked?.has(note.id)}
            selecting={selecting}
            pick={pick}
          />
        ))}
        {virtual &&
          spacer(Math.max(0, rows.length - Math.max(first, last)) * rowHeight)}
      </ul>
    </div>
  );
});
