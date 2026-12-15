import { rename, smartFilter } from '@note/shared';
import { useMutation } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import type { Folder } from '../../../data/repository.js';
import { t } from '../../../shared/i18n/i18n.js';
import { useRepository } from '../../../data/hooks/use-repository.js';
import {
  type Placement,
  type Positioned,
  unsectioned,
  samePlacement,
  placementKey,
  appendPosition,
  positionUpdates,
} from '../positions.js';
import { readRange } from '../smart-fields.js';
import {
  labels,
  scopeKey,
  type Action,
  type DeletableScope,
  type Editor,
  type EntityKind,
  type Mutation,
  type SidebarProps,
} from '../model.js';

import { useSidebarDrag } from './use-sidebar-drag.js';
import { useFolderTree } from './use-folder-tree.js';
import { useSidebarDelete } from './use-sidebar-delete.js';

/** The sidebar's state: the open menu and form, drag and drop, and writes. */
export const useSidebarState = (props: SidebarProps) => {
  const {
    scope,
    select,
    sections,
    folders,
    tags,
    smartFolders,
    collapsed,
    activeCount,
    toggleSection,
    changed,
  } = props;
  const repo = useRepository();
  const [menu, setMenu] = useState<string>();
  const [editor, setEditor] = useState<Editor>();
  const [formError, setFormError] = useState<string>();
  const idPrefix = useId();
  const editorId = `${idPrefix}-form`;
  const imageInput = useRef<HTMLInputElement>(null);
  const imageTarget = useRef<string>(undefined);
  useEffect(() => {
    if (menu)
      document
        .getElementById(`${idPrefix}-${menu}-actions`)
        ?.querySelector<HTMLButtonElement>('button:not(:disabled)')
        ?.focus();
    if (editor)
      document
        .getElementById(editorId)
        ?.querySelector<HTMLElement>('input, select, button')
        ?.focus();
  }, [menu, editor, idPrefix, editorId]);
  const { sectionsInOrder, byId, siblings, insideSubtree, moveDestinations } =
    useFolderTree(sections, folders);
  const mutation = useMutation({
    retry: false,
    mutationFn: ({ write }: Mutation) => write(),
    onSuccess: (_, { closeEditor, removed }) => {
      if (closeEditor) setEditor(undefined);
      if (removed?.some((view) => scopeKey(view) === scopeKey(scope)))
        select({ kind: 'all' });
      changed();
    },
    // A move/reorder may have made some writes before failing.
    onError: () => changed(),
  });
  const pending = mutation.isPending;

  const open = (next: Editor) => {
    mutation.reset();
    setFormError(undefined);
    setMenu(undefined);
    setEditor(next);
  };

  const run = (write: Mutation['write'], options?: Omit<Mutation, 'write'>) => {
    if (pending) return;
    setMenu(undefined);
    mutation.mutate({ write, ...options });
  };

  const order = (
    kind: 'section' | 'folder',
    rows: Positioned[],
    item: Positioned,
    index: number,
  ) => {
    const updates = positionUpdates(rows, item, index);
    if (!updates.length) return;
    run(async () => {
      for (const { id, position } of updates) {
        await (kind === 'section'
          ? repo.reorderSection(id, position)
          : repo.reorderFolder(id, position));
      }
    });
  };

  const writePlacement = async (
    folder: Folder,
    target: Placement,
    index?: number,
  ) => {
    const rows = siblings(target);
    if (samePlacement(folder, target)) return;
    if (insideSubtree(folder.id, target.parentId))
      throw new Error(t('Cannot move a folder into its own subtree.'));
    const updates = positionUpdates(rows, folder, index ?? rows.length, true);
    await repo.moveFolder(folder.id, target);
    for (const { id, position } of updates)
      await repo.reorderFolder(id, position);
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editor || pending) return;
    const data = new FormData(event.currentTarget);
    setFormError(undefined);
    if (editor.mode === 'delete') {
      const { target } = editor;
      let remove = repo.deleteSmartFolder;
      if (target.kind === 'section') remove = repo.deleteSection;
      else if (target.kind === 'folder') remove = repo.deleteFolder;
      run(() => remove.call(repo, target.id), {
        closeEditor: true,
        removed: [target],
      });
      return;
    }
    if (editor.mode === 'move') {
      const destination = moveDestinations(editor.folder).find(
        ({ placement }) => placementKey(placement) === data.get('destination'),
      );
      if (destination)
        run(() => writePlacement(editor.folder, destination.placement), {
          closeEditor: true,
        });
      return;
    }
    const nameResult = rename.safeParse({ name: data.get('name') });
    if (!nameResult.success) {
      setFormError(t('Enter a name between 1 and 200 characters.'));
      return;
    }
    const { name } = nameResult.data;
    const { kind, id } = editor;
    const placement = editor.placement ?? unsectioned;
    if (kind === 'smart') {
      const text = String(data.get('text') ?? '').trim();
      const pinned = data.get('pinned');
      try {
        const filter = smartFilter.parse({
          tags: data.getAll('tags').length ? data.getAll('tags') : undefined,
          text: text || undefined,
          pinned: pinned === '' ? undefined : pinned === 'true',
          created: readRange(data, 'created', editor.filter),
          edited: readRange(data, 'edited', editor.filter),
        });
        const input = {
          name,
          filter,
          sectionId: String(data.get('section') ?? '') || null,
        };
        run(
          () =>
            id
              ? repo.updateSmartFolder(id, input)
              : repo.createSmartFolder({ id: crypto.randomUUID(), ...input }),
          { closeEditor: true },
        );
      } catch {
        setFormError(
          t(
            'Use valid date ranges (From must not be after To), at most 50 tags, and at most 500 characters of text.',
          ),
        );
      }
      return;
    }
    run(
      () => {
        if (id) {
          if (kind === 'section') return repo.renameSection(id, name);
          if (kind === 'folder') return repo.renameFolder(id, name);
          return repo.renameTag(id, name);
        }
        const input = { id: crypto.randomUUID(), name };
        if (kind === 'section')
          return repo.createSection({
            ...input,
            position: appendPosition(sectionsInOrder),
          });
        if (kind === 'folder')
          return repo.createFolder({
            ...input,
            ...placement,
            position: appendPosition(siblings(placement)),
          });
        return repo.createTag(input);
      },
      { closeEditor: true },
    );
  };

  const { drag, setDrag, drop, setDrop, dropAction, dropEdge } = useSidebarDrag(
    {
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
    },
  );
  const createAction = (kind: EntityKind, placement?: Placement): Action => ({
    label: t('New {kind}', { kind: labels[kind] }),
    run: () => open({ mode: 'create', kind, placement }),
  });

  const confirmDelete = useSidebarDelete({
    repo,
    run,
    folders,
    byId,
    smartFolders,
    confirmDelete: props.confirmDelete,
    removeNotes: props.removeNotes,
    verifyLock: props.verifyLock,
  });
  const deleteTag = (id: string, name: string) =>
    props.confirmDelete({
      titles: [name],
      text: t(
        'It will be removed from every note that has it. No notes will be deleted.',
      ),
      confirm: () =>
        run(() => repo.deleteTag(id), { removed: [{ kind: 'tag', id }] }),
    });
  // Sections, folders and tags ask in the delete dialog; smart folders in
  // the sidebar form.
  const deleteAction = (target: DeletableScope, name: string): Action => ({
    label: t('Delete'),
    run: () => {
      setMenu(undefined);
      if (target.kind === 'section' || target.kind === 'folder')
        confirmDelete({ kind: target.kind, id: target.id }, name);
      else if (target.kind === 'tag') deleteTag(target.id, name);
      else open({ mode: 'delete', target, name });
    },
  });

  const closeEditor = () => {
    setEditor(undefined);
    setFormError(undefined);
    mutation.reset();
  };

  return {
    repo,
    menu,
    setMenu,
    editor,
    setEditor,
    formError,
    setFormError,
    drag,
    setDrag,
    drop,
    setDrop,
    idPrefix,
    editorId,
    imageInput,
    imageTarget,
    sectionsInOrder,
    byId,
    siblings,
    insideSubtree,
    mutation,
    pending,
    open,
    run,
    order,
    writePlacement,
    moveDestinations,
    submit,
    dropAction,
    dropEdge,
    createAction,
    deleteAction,
    closeEditor,
    scope,
    select,
    sections,
    folders,
    tags,
    smartFolders,
    collapsed,
    activeCount,
    toggleSection,
    changed,
  };
};
