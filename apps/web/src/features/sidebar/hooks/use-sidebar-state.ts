import { rename, smartFilter } from '@note/shared';
import { useMutation } from '@tanstack/react-query';
import {
  useEffect,
  useId,
  useRef,
  useState,
  type DragEvent,
  type FormEvent,
} from 'react';
import type { Folder } from '../../../data/repository.js';
import { t } from '../../../shared/i18n/i18n.js';
import { useRepository } from '../../../data/hooks/use-repository.js';
import {
  type Placement,
  type Positioned,
  unsectioned,
  placementOf,
  samePlacement,
  placementKey,
  sorted,
  appendPosition,
  positionUpdates,
} from '../positions.js';
import { readRange } from '../smart-fields.js';
import {
  folderEdge,
  labels,
  scopeKey,
  type Action,
  type DeletableScope,
  type DropEdge,
  type Editor,
  type EntityKind,
  type EntityScope,
  type Mutation,
  type Scope,
  type SidebarProps,
} from '../model.js';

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
  const [drag, setDrag] = useState<EntityScope>();
  const [drop, setDrop] = useState<{ key: string; edge: DropEdge }>();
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

  const mutation = useMutation({
    retry: false,
    mutationFn: ({ write }: Mutation) => write(),
    onSuccess: (_, { closeEditor, removed }) => {
      if (closeEditor) setEditor(undefined);
      if (removed && scopeKey(removed) === scopeKey(scope))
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
      else if (target.kind === 'tag') remove = repo.deleteTag;
      run(() => remove.call(repo, target.id), {
        closeEditor: true,
        removed: target,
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

  const createAction = (kind: EntityKind, placement?: Placement): Action => ({
    label: t('New {kind}', { kind: labels[kind] }),
    run: () => open({ mode: 'create', kind, placement }),
  });

  const deleteAction = (target: DeletableScope, name: string): Action => ({
    label: t('Delete'),
    run: () => open({ mode: 'delete', target, name }),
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
