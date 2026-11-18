import { createContext, useContext, type ReactNode } from 'react';
import type { NotesRepository } from './repository.js';

const Context = createContext<NotesRepository | null>(null);

export function RepositoryProvider({
  repository,
  children,
}: {
  repository: NotesRepository;
  children: ReactNode;
}) {
  return <Context.Provider value={repository}>{children}</Context.Provider>;
}

export function useRepository() {
  const repository = useContext(Context);
  if (!repository) throw new Error('Missing NotesRepository provider');
  return repository;
}
