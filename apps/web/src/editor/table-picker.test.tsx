import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { TablePicker } from './table-picker.js';

it('picks the size of a new table by pointing or with the arrow keys', () => {
  const insert = vi.fn();
  const { container } = render(<TablePicker insert={insert} />);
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

  fireEvent.pointerLeave(picker);
  fireEvent.keyDown(picker, { key: 'ArrowRight' });
  fireEvent.keyDown(picker, { key: 'ArrowDown' });
  fireEvent.click(picker);
  expect(insert).toHaveBeenLastCalledWith({ rows: 4, cols: 4 });
});
