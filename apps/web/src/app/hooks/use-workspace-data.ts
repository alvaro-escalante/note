import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import type { NotesRepository } from '../../data/repository.js';
import {
  readSpelling,
  spellChecker,
  type SpellingSettings,
} from '../../features/spelling/checker.js';

/** Sections, folders, tags, smart folders and settings, kept fresh. */
export const useWorkspaceData = (repo: NotesRepository) => {
  const sections = useQuery({ queryKey: ['sections'], queryFn: repo.sections });
  const folders = useQuery({ queryKey: ['folders'], queryFn: repo.folders });
  const tags = useQuery({ queryKey: ['tags'], queryFn: repo.tags });
  const smart = useQuery({
    queryKey: ['smart-folders'],
    queryFn: repo.smartFolders,
  });
  const settings = useQuery({ queryKey: ['settings'], queryFn: repo.settings });
  const spelling = readSpelling(settings.data?.data);
  const spellingKey = JSON.stringify(spelling);
  useEffect(() => {
    spellChecker().configure(JSON.parse(spellingKey) as SpellingSettings);
  }, [spellingKey]);
  return { sections, folders, tags, smart, settings, spelling };
};
