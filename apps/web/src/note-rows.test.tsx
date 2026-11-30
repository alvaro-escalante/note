import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import styles from './styles.css?raw';
import type { NoteSummary } from './data/repository.js';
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

function mount(rows: NoteSummary[], options: RowPills | undefined = pills) {
  return render(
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
}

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
