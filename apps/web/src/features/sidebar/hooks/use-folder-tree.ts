import { useMemo } from 'react';
import type { Folder, Section } from '../../../data/repository.js';
import { t } from '../../../shared/i18n/i18n.js';
import { type Placement, sorted } from '../positions.js';

/**
 * The folder tree, indexed: sections in order, folders by id, siblings of a
 * placement and where a folder can move. Recomputed only when they change.
 */
export const useFolderTree = (sections: Section[], folders: Folder[]) =>
  useMemo(() => {
    const sectionsInOrder = sorted(sections);
    const byId = new Map<string, Folder>();
    const indexFolders = (branch: Folder[]) => {
      for (const folder of branch) {
        byId.set(folder.id, folder);
        indexFolders(folder.children);
      }
    };
    indexFolders(folders);

    const siblings = ({ sectionId, parentId }: Placement) =>
      sorted(
        parentId
          ? (byId.get(parentId)?.children ?? [])
          : folders.filter((row) => row.sectionId === sectionId),
      );

    const insideSubtree = (folderId: string, parentId: string | null) => {
      for (
        let cursor = parentId;
        cursor;
        cursor = byId.get(cursor)?.parentId ?? null
      ) {
        if (cursor === folderId) return true;
      }
      return false;
    };

    const moveDestinations = (folder: Folder) => {
      const destinations: { placement: Placement; label: string }[] = [];
      const add = (branch: Folder[], prefix: string) => {
        for (const child of branch) {
          if (child.id === folder.id) continue;
          const label = `${prefix} / ${child.name}`;
          destinations.push({
            placement: { sectionId: child.sectionId, parentId: child.id },
            label,
          });
          add(sorted(child.children), label);
        }
      };
      for (const section of [
        { id: null, name: t('Unsectioned') },
        ...sectionsInOrder,
      ]) {
        const placement = { sectionId: section.id, parentId: null };
        destinations.push({ placement, label: section.name });
        add(siblings(placement), section.name);
      }
      return destinations;
    };

    return { sectionsInOrder, byId, siblings, insideSubtree, moveDestinations };
  }, [sections, folders]);
