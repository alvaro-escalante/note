import { fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { SettingsDialog } from './settings-dialog.js';
import type { SpellingSettings } from './spelling/checker.js';

function Harness({
  words,
  close = () => {},
}: {
  words: string[];
  close?: () => void;
}) {
  const [spelling, setSpelling] = useState<SpellingSettings>({
    enabled: true,
    languages: ['en'],
    words,
  });
  return (
    <SettingsDialog
      spelling={spelling}
      onSpellingChange={setSpelling}
      moveCheckedItems={false}
      moveCheckedItemsDisabled={false}
      onMoveCheckedItemsChange={() => {}}
      manualOrder={false}
      onManualOrderChange={() => {}}
      close={close}
    />
  );
}

const dialog = () => screen.getByRole('dialog', { name: 'Settings' });

describe('Settings > Personal dictionary', () => {
  it('shows a count row, not the words, in Settings', () => {
    render(<Harness words={['Kubernetes', 'Tiptap', 'Dexie']} />);
    const row = within(dialog()).getByRole('button', {
      name: /Personal dictionary\s*3 words/,
    });
    expect(row).toBeTruthy();
    expect(within(dialog()).queryByText('Kubernetes')).toBeNull();
    expect(within(dialog()).queryByRole('button', { name: /^Remove / })).toBe(
      null,
    );
  });

  it('opens its own page with search, removal and Back', () => {
    render(<Harness words={['Kubernetes', 'Tiptap', 'Dexie']} />);
    fireEvent.click(
      within(dialog()).getByRole('button', { name: /Personal dictionary/ }),
    );
    const back = within(dialog()).getByRole('button', { name: 'Back' });
    expect(document.activeElement).toBe(back);
    // The rest of Settings is gone while the page is open.
    expect(within(dialog()).queryByText('Accent colour')).toBeNull();
    const list = within(dialog()).getByRole('list', {
      name: 'Dictionary words',
    });
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['Dexie', 'Kubernetes', 'Tiptap']);

    fireEvent.change(
      within(dialog()).getByRole('searchbox', {
        name: 'Search the dictionary',
      }),
      { target: { value: 'tip' } },
    );
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['Tiptap']);

    fireEvent.click(
      within(dialog()).getByRole('button', { name: 'Remove Tiptap' }),
    );
    expect(within(dialog()).getByText('No words match “tip”.')).toBeTruthy();
    expect(within(dialog()).getByText('2 words')).toBeTruthy();

    fireEvent.click(back);
    expect(
      within(dialog()).getByRole('button', {
        name: /Personal dictionary\s*2 words/,
      }),
    ).toBeTruthy();
    expect(within(dialog()).getByText('Accent colour')).toBeTruthy();
  });

  it('shows an empty state with no words', () => {
    render(<Harness words={[]} />);
    fireEvent.click(
      within(dialog()).getByRole('button', {
        name: /Personal dictionary\s*0 words/,
      }),
    );
    expect(within(dialog()).getByText(/No words yet\./)).toBeTruthy();
    expect(within(dialog()).queryByRole('searchbox')).toBeNull();
  });

  it('Escape steps back from the dictionary, then closes Settings', () => {
    const close = vi.fn();
    render(<Harness words={['Dexie']} close={close} />);
    fireEvent.click(
      within(dialog()).getByRole('button', { name: /Personal dictionary/ }),
    );
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(close).not.toHaveBeenCalled();
    expect(within(dialog()).getByText('Accent colour')).toBeTruthy();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(close).toHaveBeenCalledOnce();
  });
});
