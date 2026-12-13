import type {
  Folder,
  NoteSummary,
  SmartFolder,
} from '../../../data/repository.js';
import type { useRepository } from '../../../data/hooks/use-repository.js';
import { t } from '../../../shared/i18n/i18n.js';
import { deepestFirst } from '../folders.js';
import type { Mutation, SidebarProps } from '../model.js';

type Target = { kind: 'section' | 'folder'; id: string };

/**
 * Deleting a section or folder, asked in the delete dialog: keep what is
 * inside (it moves up, as before), or delete it all. Notes go to Recently
 * Deleted like any note delete, so they can be restored.
 */
export const useSidebarDelete = ({
  repo,
  run,
  folders,
  byId,
  smartFolders,
  confirmDelete,
  removeNotes,
  verifyLock,
}: Pick<SidebarProps, 'confirmDelete' | 'removeNotes' | 'verifyLock'> & {
  repo: ReturnType<typeof useRepository>;
  run: (write: Mutation['write'], options?: Omit<Mutation, 'write'>) => void;
  folders: Folder[];
  byId: Map<string, Folder>;
  smartFolders: SmartFolder[];
}) => {
  // The folders that go with it, children first: each delete moves its
  // notes up, so they all end where the deleted tree hung.
  const inside = ({ kind, id }: Target) => {
    if (kind === 'section')
      return deepestFirst(folders.filter((row) => row.sectionId === id));
    const folder = byId.get(id);
    return folder ? deepestFirst([folder]) : [];
  };

  const deleteAll = (target: Target, gone: Folder[], notes: NoteSummary[]) =>
    run(
      async () => {
        await removeNotes(notes.map(({ id }) => id));
        for (const folder of gone)
          for (const list of (await repo.lists?.(folder.id)) ?? [])
            await repo.deleteList?.(list.id);
        for (const folder of gone) await repo.deleteFolder(folder.id);
        if (target.kind === 'folder') return;
        for (const smart of smartFolders)
          if (smart.sectionId === target.id)
            await repo.deleteSmartFolder(smart.id);
        await repo.deleteSection(target.id);
      },
      {
        removed: [
          target,
          ...gone.map(({ id }) => ({ kind: 'folder' as const, id })),
        ],
      },
    );

  // Locked notes inside need the lock password, as when deleted one by one.
  const deleteInside = async (target: Target) => {
    const gone = inside(target);
    const ids = new Set(gone.map(({ id }) => id));
    const notes = (await repo.notes()).filter(
      ({ folderId }) => folderId !== null && ids.has(folderId),
    );
    const locked = notes.filter((note) => note.locked === true).length;
    if (!locked) return deleteAll(target, gone, notes);
    confirmDelete({
      titles: notes.map(({ title }) => title),
      locked,
      verify: verifyLock,
      confirm: () => deleteAll(target, gone, notes),
    });
  };

  // Deletes it alone; what is inside moves up.
  const keep = (target: Target) =>
    run(
      () =>
        target.kind === 'section'
          ? repo.deleteSection(target.id)
          : repo.deleteFolder(target.id),
      { removed: [target] },
    );

  // Nothing inside to keep or delete: no question asked.
  const empty = async ({ kind, id }: Target) => {
    if (kind === 'section')
      return (
        !folders.some((row) => row.sectionId === id) &&
        !smartFolders.some((row) => row.sectionId === id)
      );
    if (byId.get(id)?.children.length) return false;
    const [notes, lists] = await Promise.all([
      repo.notes({ folderId: id }),
      repo.lists?.(id),
    ]);
    return !notes.length && !lists?.length;
  };

  const ask = (target: Target, name: string) => {
    const section = target.kind === 'section';
    confirmDelete({
      titles: [name],
      text: section
        ? t(
            'Keep its folders and smart folders, unsectioned, or delete them with the notes inside. Deleted notes stay in Recently Deleted for 30 days.',
          )
        : t(
            'Keep its notes and child folders, one level up, or delete them all. Deleted notes stay in Recently Deleted for 30 days.',
          ),
      confirmLabel: section ? t('Keep folders') : t('Keep notes'),
      confirm: () => keep(target),
      permanentLabel: section
        ? t('Delete notes inside')
        : t('Delete all notes'),
      confirmPermanent: () =>
        void deleteInside(target).catch((error: unknown) =>
          run(() => Promise.reject(error)),
        ),
    });
  };

  return (target: Target, name: string) =>
    void empty(target)
      .then((nothing) => (nothing ? keep(target) : ask(target, name)))
      .catch((error: unknown) => run(() => Promise.reject(error)));
};
