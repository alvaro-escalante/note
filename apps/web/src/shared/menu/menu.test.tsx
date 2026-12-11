import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { styles } from '../../../test/styles.js';
import { MenuItem, MoreButton } from './menu.js';
import { NoteMenu } from '../../features/notes/menu/note-menu.js';
import { ToolbarPopover } from '../../app/toolbar.js';

const sources = import.meta.glob<string>(
  ['../../**/*.{ts,tsx}', '!../../**/*.test.*'],
  {
    query: '?raw',
    import: 'default',
    eager: true,
  },
);

describe('shared menu', () => {
  it('note menus and toolbar popovers render the shared panel and rows', () => {
    const anchor = document.createElement('button');
    document.body.append(anchor);
    render(
      <>
        <NoteMenu
          target={{ id: 'n', anchor, source: 'list' }}
          label="Actions"
          close={() => {}}
        >
          <MenuItem shortcut="⌘B" checked>
            Bold
          </MenuItem>
        </NoteMenu>
        <ToolbarPopover label="More workspace options" icon="…">
          <MenuItem>Settings</MenuItem>
        </ToolbarPopover>
      </>,
    );
    expect(
      screen
        .getByRole('dialog', { name: 'Actions' })
        .classList.contains('menu-panel'),
    ).toBe(true);
    expect(
      document
        .querySelector('.toolbar-popover')!
        .classList.contains('menu-panel'),
    ).toBe(true);
    const bold = screen.getByRole('button', { name: 'Bold' });
    expect(bold.classList.contains('menu-item')).toBe(true);
    expect(bold.querySelector('.menu-shortcut')?.textContent).toBe('⌘B');
    expect(bold.querySelector('.menu-check svg')).not.toBeNull();
  });

  it('every "..." trigger uses the thin workspace icon button', () => {
    render(<MoreButton aria-label="Note actions" />);
    const button = screen.getByRole('button', { name: 'Note actions' });
    expect(button.classList.contains('toolbar-icon')).toBe(true);
    expect(button.classList.contains('more-trigger')).toBe(true);
    expect(button.querySelector('svg.more-icon')).not.toBeNull();
  });

  it('no component builds its own menu rows or three-dot icon', () => {
    const files = Object.entries(sources);
    expect(files.length).toBeGreaterThan(20);
    for (const [file, text] of files) {
      if (file === './menu.tsx') continue;
      expect(text, file).not.toMatch(/note-menu-item|\bEllipsis\b|⋯/);
    }
  });
  it('keeps checkable rows aligned with the rest: the check sits in the gutter', () => {
    const check = styles.slice(styles.indexOf('.menu-check {')).split('}')[0]!;
    expect(check).toContain('position: absolute');
  });
});
