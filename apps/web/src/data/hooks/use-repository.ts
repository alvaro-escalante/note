import { useContext } from 'react';
import { RepositoryContext } from '../context.js';

export const useRepository = () => {
  const repository = useContext(RepositoryContext);
  if (!repository) throw new Error('Missing NotesRepository provider');
  return repository;
};
