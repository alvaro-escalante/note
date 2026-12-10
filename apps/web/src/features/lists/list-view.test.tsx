import 'fake-indexeddb/auto';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { RepositoryProvider } from '../../data/context.js';
import { LocalRepository } from '../../data/localRepository.js';
import { ApiError } from '../../data/repository.js';
import { ListView } from './list-view.js';

const setup = async () => {
  const user = { id: crypto.randomUUID(), email: 'a@example.com' };
  const repo = new LocalRepository(
    {
      me: vi.fn().mockRejectedValue(new ApiError(401, 'No cookie')),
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
});
