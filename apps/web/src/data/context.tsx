import { createContext, type ReactNode } from 'react';
import type { NotesRepository } from './repository.js';

export const RepositoryContext = createContext<NotesRepository | null>(null);

export function RepositoryProvider({
  repository,
  children,
}: {
  repository: NotesRepository;
  children: ReactNode;
}) {
  return (
    <RepositoryContext.Provider value={repository}>
      {children}
    </RepositoryContext.Provider>
  );
}
