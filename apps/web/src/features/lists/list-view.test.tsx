import 'fake-indexeddb/auto';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { RepositoryProvider } from '../../data/context.js';
import { LocalRepository } from '../../data/localRepository.js';
import { ListView } from './list-view.js';
import { apiError } from '../../data/repository.js';

const setup = async () => {
  const user = { id: crypto.randomUUID(), email: 'a@example.com' };
  const repo = new LocalRepository(
    {
      me: vi.fn().mockRejectedValue(apiError(401, 'No cookie')),
      login: vi.fn().mockResolvedValue(user),
      logout: vi.fn().mockResolvedValue(undefined),
    },
    crypto.randomUUID(),
  );
  await repo.login({ email: user.email, password: 'example' });
  const id = crypto.randomUUID();
  await repo.createList({ id, folderId: null, title: 'Groceries' });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RepositoryProvider repository={repo}>
        <ListView id={id} onError={(error) => console.error(error)} />
      </RepositoryProvider>
    </QueryClientProvider>,
  );
  await screen.findByDisplayValue('Groceries');
  return repo;
};

const add = async (text: string) => {
  const input = await screen.findByRole('textbox', { name: 'New item' });
  fireEvent.change(input, { target: { value: text } });
  fireEvent.keyDown(input, { key: 'Enter' });
  await screen.findByText(text);
};

describe('ListView', () => {
  it('adds items with + and Enter, ticks them into Completed and back', async () => {
    await setup();
    fireEvent.click(screen.getByRole('button', { name: 'New item' }));
    await add('cafe');
    await add('agua');
    expect(screen.getByText('2 items')).toBeTruthy();
    // Only the circle completes an item.
    fireEvent.click(screen.getByText('cafe'));
    expect(screen.getByRole('textbox', { name: 'Item' })).toBeTruthy();
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Item' }), {
      key: 'Escape',
    });
    expect(screen.queryByText('Completed (1)')).toBeNull();
    fireEvent.click(
      screen.getAllByRole('checkbox', { name: 'Mark as done' })[0]!,
    );
    await screen.findByText('Completed (1)');
    expect(
      screen.getByRole('checkbox', { name: 'Mark as not done' }).closest('li')
        ?.textContent,
    ).toBe('cafe');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Mark as not done' }));
    await waitFor(() => expect(screen.queryByText('Completed (1)')).toBeNull());
  });

  it('renames by tapping the text and deletes with the x', async () => {
    await setup();
    fireEvent.click(screen.getByRole('button', { name: 'New item' }));
    await add('queso');
    fireEvent.blur(await screen.findByRole('textbox', { name: 'New item' }));
    fireEvent.click(screen.getByText('queso'));
    const input = screen.getByRole('textbox', { name: 'Item' });
    fireEvent.change(input, { target: { value: 'queso untar' } });
    fireEvent.blur(input);
    await screen.findByText('queso untar');
    fireEvent.click(screen.getByText('queso untar'));
    fireEvent.click(screen.getByRole('button', { name: 'Delete item' }));
    await waitFor(() => expect(screen.queryByText('queso untar')).toBeNull());
    expect(screen.getByText('0 items')).toBeTruthy();
  });

  it('adds with + while the new item field is still open', async () => {
    await setup();
    const plus = screen.getByRole('button', { name: 'New item' });
    fireEvent.click(plus);
    const input = screen.getByRole('textbox', { name: 'New item' });
    fireEvent.change(input, { target: { value: 'pan' } });
    fireEvent.click(plus);
    await screen.findByText('pan');
    const next = screen.getByRole<HTMLInputElement>('textbox', {
      name: 'New item',
    });
    expect(next.value).toBe('');
    expect(document.activeElement).toBe(next);
  });

  it('lists completed items with the last ticked on top', async () => {
    await setup();
    fireEvent.click(screen.getByRole('button', { name: 'New item' }));
    for (const text of ['uno', 'dos', 'tres']) await add(text);
    fireEvent.blur(screen.getByRole('textbox', { name: 'New item' }));
    const tick = async (text: string, count: number) => {
      // Apart in time, so no two share a tick instant.
      await new Promise((resolve) => setTimeout(resolve, 5));
      fireEvent.click(
        screen.getByText(text).closest('li')!.querySelector('.list-check')!,
      );
      await screen.findByText(`Completed (${count})`);
    };
    await tick('tres', 1);
    await tick('uno', 2);
    await tick('dos', 3);
    expect(
      Array.from(
        document.querySelectorAll('.list-items-done li'),
        (row) => row.textContent,
      ),
    ).toEqual(['dos', 'uno', 'tres']);
  });

  it('removes an emptied item on Backspace and edits the one above', async () => {
    await setup();
    fireEvent.click(screen.getByRole('button', { name: 'New item' }));
    const input = screen.getByRole('textbox', { name: 'New item' });
    fireEvent.change(input, { target: { value: 'a' } });
    fireEvent.keyDown(input, { key: 'Backspace' });
    expect(input.isConnected).toBe(true);
    fireEvent.change(input, { target: { value: '' } });
    fireEvent.keyDown(input, { key: 'Backspace', repeat: true });
    expect(input.isConnected).toBe(true);
    fireEvent.keyDown(input, { key: 'Backspace' });
    expect(screen.queryByRole('textbox', { name: 'New item' })).toBeNull();
    expect(screen.getByText('0 items')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'New item' }));
    await add('pan');
    await add('leche');
    fireEvent.blur(screen.getByRole('textbox', { name: 'New item' }));
    fireEvent.click(screen.getByText('leche'));
    const saved = screen.getByRole('textbox', { name: 'Item' });
    fireEvent.change(saved, { target: { value: '' } });
    fireEvent.keyDown(saved, { key: 'Backspace' });
    await waitFor(() => expect(screen.queryByText('leche')).toBeNull());
    await screen.findByText('1 item');
    const above = screen.getByRole<HTMLInputElement>('textbox', {
      name: 'Item',
    });
    expect(above.value).toBe('pan');
    expect(document.activeElement).toBe(above);
    // The cursor sits after its last letter.
    expect(above.selectionStart).toBe(above.value.length);
    expect(above.selectionEnd).toBe(above.value.length);
    fireEvent.blur(above);

    // From a new item, Backspace goes back to the last one.
    fireEvent.click(screen.getByRole('button', { name: 'New item' }));
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'New item' }), {
      key: 'Backspace',
    });
    expect(screen.getByRole('textbox', { name: 'Item' })).toBe(
      document.activeElement,
    );
  });
});
