import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { Editor } from '@tiptap/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { formatCommands } from './format-commands.js';
import { ListSwitcher } from './list-switcher.js';

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const setup = () => {
  const run = (name: string) => vi.fn(() => name !== '');
  const format = {
    taskList: run('task'),
    bulletList: run('bullet'),
    orderedList: run('ordered'),
    dashedList: run('dashed'),
  } as unknown as ReturnType<typeof formatCommands>;
  render(
    <ListSwitcher editor={{} as Editor} format={format} formatting={null} />,
  );
  return {
    format,
    group: screen.getByRole('group', { name: 'Lists and tables' }),
  };
};

const names = () =>
  screen.getAllByRole('button', { hidden: true }).map((b) => b.ariaLabel);

describe('ListSwitcher', () => {
  it('starts as the checklist button with the other kinds beside it', () => {
    setup();
    expect(names()).toEqual([
      'Checklist',
      'Bulleted List',
      'Numbered List',
      'Dashed List',
      'Table',
    ]);
  });

  it('applies a pick, and shows it as the button once it closes', () => {
    const { format, group } = setup();
    fireEvent.pointerEnter(group);
    fireEvent.click(screen.getByRole('button', { name: 'Dashed List' }));
    expect(format.dashedList).toHaveBeenCalledOnce();
    // Nothing moves under the pointer while it is open.
    expect(names()[0]).toBe('Checklist');
    fireEvent.pointerLeave(group);
    expect(names()[0]).toBe('Dashed List');
    expect(localStorage.getItem('note.listSwitcher')).toBe('dash');
  });
});
