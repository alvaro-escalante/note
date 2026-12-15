import { act, fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { styles } from '../../../../test/styles.js';
import type { NoteSummary } from '../../../data/repository.js';
import { NoteRows, rowPills, type RowPills } from './note-rows.js';

const at = '2026-01-03T00:00:00.000Z';
const summary = (
  id: string,
  extra: Partial<NoteSummary> = {},
): NoteSummary => ({
  id: `00000000-0000-4000-8000-00000000000${id}`,
  version: 1,
  serverSeq: '1',
  updatedAt: at,
  deletedAt: null,
  folderId: null,
  title: `Note ${id}`,
  bodyHash: '',
  pinned: false,
  createdAt: at,
  editedAt: at,
  tagIds: [],
  preview: 'Preview',
  ...extra,
});
const folderId = '10000000-0000-4000-8000-000000000001';
const tagIds = ['a', 'b', 'c', 'd'].map(
  (letter) => `20000000-0000-4000-8000-00000000000${letter}`,
);
const pills: RowPills = {
  folders: new Map([[folderId, 'A very long folder name that will not fit']]),
  tags: new Map(tagIds.map((id, index) => [id, `tag${index + 1}`])),
  showFolder: true,
};

const mount = (rows: NoteSummary[], options: RowPills | undefined = pills) =>
  render(
    <div className="note-list">
      <NoteRows
        rows={rows}
        virtual={false}
        openNote={() => {}}
        setMenu={() => {}}
        lockedNotes={new Set()}
        pills={options}
      />
    </div>,
  );

describe('note list pills', () => {
  it('shows the folder first, then two tags and +N for the rest', () => {
    const note = summary('1', { folderId, tagIds });
    expect(rowPills(note, pills)).toEqual({
      folder: 'A very long folder name that will not fit',
      tags: ['tag1', 'tag2'],
      more: 2,
    });
    const { container } = mount([note]);
    const shown = Array.from(container.querySelectorAll('.note-pill')).map(
      (pill) => pill.textContent,
    );
    expect(shown).toEqual([
      'A very long folder name that will not fit',
      '#tag1',
      '#tag2',
      '+2',
    ]);
    expect(container.querySelector('.note-pill svg')).not.toBeNull();
  });

  it('omits the folder pill in a folder view', () => {
    const note = summary('1', { folderId, tagIds: tagIds.slice(0, 1) });
    const { container } = mount([note], { ...pills, showFolder: false });
    expect(
      Array.from(container.querySelectorAll('.note-pill')).map(
        (p) => p.textContent,
      ),
    ).toEqual(['#tag1']);
  });

  it('opens a clicked pill, and the note from anywhere else', () => {
    const openNote = vi.fn();
    const openPill = vi.fn();
    const note = summary('1', { folderId, tagIds: tagIds.slice(0, 1) });
    const { getByText } = render(
      <NoteRows
        rows={[note]}
        virtual={false}
        openNote={openNote}
        openPill={openPill}
        setMenu={() => {}}
        lockedNotes={new Set()}
        pills={pills}
      />,
    );
    fireEvent.click(getByText('#tag1'));
    expect(openPill).toHaveBeenCalledWith(
      { kind: 'tag', id: tagIds[0] },
      note.id,
    );
    fireEvent.click(getByText('A very long folder name that will not fit'));
    expect(openPill).toHaveBeenLastCalledWith(
      { kind: 'folder', id: folderId },
      note.id,
    );
    expect(openNote).not.toHaveBeenCalled();
    fireEvent.click(getByText('Note 1'));
    expect(openNote).toHaveBeenCalledWith(note.id);
  });

  it('reserves the pill line on every row so heights match', () => {
    const { container } = mount([
      summary('1', { tagIds: tagIds.slice(0, 1) }),
      summary('2'),
    ]);
    expect(container.querySelectorAll('.note-pills')).toHaveLength(2);
    const bare = mount([summary('3')]).container;
    expect(bare.querySelector('.note-pills')).toBeNull();
  });

  it('truncates long names and keeps pills at the specified size', () => {
    const rule = (selector: string) =>
      styles.slice(styles.indexOf(`${selector} {`)).split('}')[0]!;
    expect(rule('.note-rows .note-row .note-pill-text')).toContain(
      'text-overflow: ellipsis',
    );
    const pill = rule('\n.note-pill');
    for (const declaration of [
      'block-size: 18px',
      'border-radius: 6px',
      'font-size: 11px',
      'color: var(--muted)',
      'max-inline-size',
    ])
      expect(pill).toContain(declaration);
  });
});

describe('dragging note rows', () => {
  const rows = ['1', '2', '3'].map((id) => summary(id));
  const boxes = () =>
    vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: HTMLElement) {
        const id = this.dataset.noteId;
        const index = rows.findIndex((row) => row.id === id);
        // The column: tall enough that no drag here scrolls it.
        if (index < 0) return { top: 0, height: 600, bottom: 600 } as DOMRect;
        return {
          top: index * 64,
          height: 64,
          bottom: index * 64 + 64,
          left: 0,
          right: 300,
          width: 300,
          x: 0,
          y: index * 64,
          toJSON: () => ({}),
        } as DOMRect;
      });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });
  const mountDraggable = () => {
    const reorder = vi.fn();
    const openNote = vi.fn();
    const pick = vi.fn();
    const view = render(
      <div className="note-list">
        <NoteRows
          rows={rows}
          virtual={false}
          openNote={openNote}
          setMenu={() => {}}
          lockedNotes={new Set()}
          pick={pick}
          reorder={reorder}
        />
      </div>,
    );
    const button = (index: number) =>
      view.container.querySelectorAll<HTMLButtonElement>('.note-row')[index]!;
    return { reorder, openNote, pick, button, view };
  };

  it('moves a row with the mouse and does not open it', () => {
    boxes();
    const { reorder, openNote, button, view } = mountDraggable();
    fireEvent.pointerDown(button(0), {
      button: 0,
      pointerId: 1,
      pointerType: 'mouse',
      clientY: 10,
    });
    fireEvent.pointerMove(window, { pointerId: 1, clientY: 30 });
    fireEvent.pointerMove(window, { pointerId: 1, clientY: 150 });
    const lifted = view.container.querySelector('li[data-dragging]');
    expect(lifted?.getAttribute('data-note-id')).toBe(rows[0]!.id);
    // The held row shows the reorder handle instead of its ••• button.
    expect(lifted?.querySelector('.note-row-reorder')).not.toBeNull();
    expect(lifted?.querySelector('button.note-row-actions')).toBeNull();
    fireEvent.pointerUp(window, { pointerId: 1, clientY: 150 });
    fireEvent.click(button(0));
    expect(reorder).toHaveBeenCalledWith(rows[0]!.id, 0, 2);
    expect(openNote).not.toHaveBeenCalled();
    expect(view.container.querySelector('li[data-dragging]')).toBeNull();
  });

  it('a touch hold without moving picks the row, as before', () => {
    vi.useFakeTimers();
    boxes();
    const { reorder, pick, button } = mountDraggable();
    fireEvent.pointerDown(button(1), {
      button: 0,
      pointerId: 2,
      pointerType: 'touch',
      clientY: 80,
    });
    act(() => vi.advanceTimersByTime(500));
    fireEvent.pointerUp(window, { pointerId: 2, clientY: 80 });
    expect(pick).toHaveBeenCalledWith(rows[1]!.id, 'toggle');
    expect(reorder).not.toHaveBeenCalled();
  });

  it('a touch hold then a drag reorders', () => {
    vi.useFakeTimers();
    boxes();
    const { reorder, pick, button } = mountDraggable();
    fireEvent.pointerDown(button(2), {
      button: 0,
      pointerId: 3,
      pointerType: 'touch',
      clientY: 150,
    });
    act(() => vi.advanceTimersByTime(500));
    fireEvent.pointerMove(window, { pointerId: 3, clientY: 20 });
    fireEvent.pointerUp(window, { pointerId: 3, clientY: 20 });
    expect(reorder).toHaveBeenCalledWith(rows[2]!.id, 2, 0);
    expect(pick).not.toHaveBeenCalled();
  });
});
