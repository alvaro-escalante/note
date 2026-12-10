import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { TablePicker } from './table-picker.js';

it('picks the size of a new table by pointing or with the arrow keys', () => {
  const insert = vi.fn();
  const { container } = render(<TablePicker insert={insert} />);
  const toggle = screen.getByRole('button', { name: 'Table' });
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  fireEvent.click(toggle);
  const picker = screen.getByRole('button', {
    name: 'Insert table, 3 columns by 3 rows',
  });
  const cell = container.querySelector('[data-row="2"][data-col="4"]')!;
  fireEvent.pointerOver(cell);
  expect(picker.getAttribute('aria-label')).toBe(
    'Insert table, 4 columns by 2 rows',
  );
  expect(container.querySelectorAll('[data-on]')).toHaveLength(8);
  fireEvent.click(picker);
  expect(insert).toHaveBeenLastCalledWith({ rows: 2, cols: 4 });

  // Inserting closes the grid.
  expect(screen.queryByRole('button', { name: /^Insert table/ })).toBeNull();
  fireEvent.click(toggle);
  const again = screen.getByRole('button', { name: /^Insert table/ });
  fireEvent.keyDown(again, { key: 'ArrowRight' });
  fireEvent.keyDown(again, { key: 'ArrowDown' });
  fireEvent.click(again);
  expect(insert).toHaveBeenLastCalledWith({ rows: 4, cols: 4 });
});
