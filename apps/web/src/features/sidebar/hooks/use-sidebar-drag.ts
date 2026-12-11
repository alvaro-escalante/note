import type {
  Folder,
  NotesRepository,
  SmartFolder,
} from '../../../data/repository.js';
import type { useFolderTree } from './use-folder-tree.js';
import { useState, type DragEvent } from 'react';
import {
  type Placement,
  type Positioned,
  placementOf,
  samePlacement,
} from '../positions.js';
import {
  folderEdge,
  scopeKey,
  type DropEdge,
  type Editor,
  type EntityScope,
  type Mutation,
  type Scope,
} from '../model.js';

type Tree = ReturnType<typeof useFolderTree>;

/** Dragging sections, folders and smart folders to reorder or move them. */
export const useSidebarDrag = ({
  pending,
  editor,
  sectionsInOrder,
  smartFolders,
  byId,
  siblings,
  insideSubtree,
  order,
  run,
  writePlacement,
  repo,
}: Pick<Tree, 'sectionsInOrder' | 'byId' | 'siblings' | 'insideSubtree'> & {
  pending: boolean;
  editor?: Editor;
  smartFolders: SmartFolder[];
  order: (
    kind: 'section' | 'folder',
    rows: Positioned[],
    item: Positioned,
    index: number,
  ) => void;
  run: (write: Mutation['write'], options?: Omit<Mutation, 'write'>) => void;
  writePlacement: (
    folder: Folder,
    target: Placement,
    index?: number,
  ) => Promise<void>;
  repo: NotesRepository;
}) => {
  const [drag, setDrag] = useState<EntityScope>();
  const [drop, setDrop] = useState<{ key: string; edge: DropEdge }>();
  const dropAction = (
    target: Scope,
    edge: DropEdge,
  ): (() => void) | undefined => {
    if (!drag || pending || editor || scopeKey(drag) === scopeKey(target))
      return;
    if (drag.kind === 'section' && target.kind === 'section') {
      const source = sectionsInOrder.find(({ id }) => id === drag.id);
      const index = sectionsInOrder
        .filter(({ id }) => id !== drag.id)
        .findIndex(({ id }) => id === target.id);
      if (source && index >= 0 && edge !== 'inside') {
        return () =>
          order(
            'section',
            sectionsInOrder,
            source,
            index + Number(edge === 'after'),
          );
      }
    }
    if (
      drag.kind === 'smart' &&
      edge === 'inside' &&
      (target.kind === 'unsectioned' || target.kind === 'section')
    ) {
      const sectionId = 'id' in target ? target.id : null;
      const source = smartFolders.find(({ id }) => id === drag.id);
      if (source && source.sectionId !== sectionId)
        return () =>
          run(() => repo.updateSmartFolder(source.id, { sectionId }));
    }
    if (drag.kind !== 'folder') return;
    const source = byId.get(drag.id);
    if (!source) return;
    if (
      edge === 'inside' &&
      (target.kind === 'section' ||
        target.kind === 'unsectioned' ||
        target.kind === 'folder')
    ) {
      const folder = target.kind === 'folder' ? byId.get(target.id) : undefined;
      const placement = folder
        ? { sectionId: folder.sectionId, parentId: folder.id }
        : { sectionId: 'id' in target ? target.id : null, parentId: null };
      if (
        samePlacement(source, placement) ||
        insideSubtree(source.id, placement.parentId)
      )
        return;
      return () => run(() => writePlacement(source, placement));
    }
    if (target.kind !== 'folder' || edge === 'inside') return;
    const folder = byId.get(target.id);
    if (!folder || insideSubtree(source.id, folder.parentId)) return;
    const placement = placementOf(folder);
    const rows = siblings(placement);
    const index = rows
      .filter(({ id }) => id !== source.id)
      .findIndex(({ id }) => id === folder.id);
    if (index < 0) return;
    const insertion = index + Number(edge === 'after');
    return samePlacement(source, placement)
      ? () => order('folder', rows, source, insertion)
      : () => run(() => writePlacement(source, placement, insertion));
  };

  const dropEdge = (
    event: DragEvent<HTMLDivElement>,
    target: Scope,
  ): DropEdge => {
    const { top, height } = event.currentTarget.getBoundingClientRect();
    const fraction = height ? (event.clientY - top) / height : 0.5;
    if (drag?.kind === 'section') return fraction < 0.5 ? 'before' : 'after';
    if (target.kind === 'folder') return folderEdge(fraction);
    return 'inside';
  };

  return { drag, setDrag, drop, setDrop, dropAction, dropEdge };
};
