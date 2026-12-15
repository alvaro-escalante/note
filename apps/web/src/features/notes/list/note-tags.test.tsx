import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { NoteSummary, Tag } from '../../../data/repository.js';
import { NoteTags } from './note-tags.js';

const tag = (id: string, name: string) => ({ id, name }) as Tag;

describe('note tag picker', () => {
  it('adds the typed tag on Enter, creating it when it is new', () => {
    const change = vi.fn();
    const add = vi.fn();
    render(
      <NoteTags
        note={{ tagIds: [] } as unknown as NoteSummary}
        tags={[tag('1', 'Work')]}
        disabled={false}
        change={change}
        add={add}
      />,
    );
    const enter = (text: string) => {
      fireEvent.click(screen.getByRole('button', { name: 'Add tag' }));
      const input = screen.getByRole('textbox');
      expect(document.activeElement).toBe(input);
      fireEvent.change(input, { target: { value: text } });
      fireEvent.keyDown(input, { key: 'Enter' });
    };
    enter('  home ');
    expect(add).toHaveBeenCalledWith('home');
    enter('work');
    expect(change).toHaveBeenCalledWith('1', true);
    expect(add).toHaveBeenCalledTimes(1);
  });
});
