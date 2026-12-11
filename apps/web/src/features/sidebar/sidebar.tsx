import { rename, smartFilter, type SmartFilter } from '@note/shared';
import { useMutation } from '@tanstack/react-query';
import {
  ChevronRight,
  Folder as FolderIcon,
  FolderInput,
  FolderPlus,
  FolderSearch,
  ImageMinus,
  ImagePlus,
  ListFilter,
  Notebook,
  NotebookPen,
  Pencil,
  Pin,
  Plus,
  Tag as TagIcon,
  Trash2,
} from 'lucide-react';
import {
  useEffect,
  useId,
  useRef,
  useState,
  type DragEvent,
  type FormEvent,
  type ReactNode,
} from 'react';
import { folderThumbnail } from './folder-image.js';
import { MenuItem, MoreButton } from '../../shared/menu/menu.js';
import type {
  Folder,
  Section,
  SmartFolder,
  Tag,
} from '../../data/repository.js';
import { t } from '../../shared/i18n/i18n.js';
import { useRepository } from '../../data/hooks/use-repository.js';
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
} from './positions.js';
import { readRange, SmartFields } from './smart-fields.js';

type EntityKind = 'section' | 'folder' | 'tag' | 'smart';
const createIcons = {
  section: NotebookPen,
  folder: FolderPlus,
  tag: TagIcon,
  smart: FolderSearch,
} satisfies Record<EntityKind, typeof FolderPlus>;
type BuiltinKind = 'all' | 'pinned' | 'trash' | 'unsectioned';
type EntityScope = { [K in EntityKind]: { kind: K; id: string } }[EntityKind];
export type Scope =
  { [K in BuiltinKind]: { kind: K } }[BuiltinKind] | EntityScope;

type SidebarProps = {
  scope: Scope;
  select: (scope: Scope) => void;
  sections: Section[];
  folders: Folder[];
  tags: Tag[];
  smartFolders: SmartFolder[];
  collapsed: string[];
  activeCount?: number;
  toggleSection: (id: string) => void;
  changed: () => void;
};
type Action = { label: string; run: () => void; disabled?: boolean };

const actionIcon = (label: string) => {
  if (label === t('New {kind}', { kind: labels.folder })) return FolderPlus;
  if (Object.values(labels).some((kind) => label === t('New {kind}', { kind })))
    return Plus;
  if (label === t('Rename') || label === t('Edit')) return Pencil;
  if (label.startsWith(t('Move to'))) return FolderInput;
  if (label === t('Add image…') || label === t('Change image…'))
    return ImagePlus;
  if (label === t('Remove image')) return ImageMinus;
  if (label === t('Delete')) return Trash2;
};
const scopeIcons = {
  all: Notebook,
  pinned: Pin,
  trash: Trash2,
  unsectioned: ListFilter,
  folder: FolderIcon,
  smart: FolderSearch,
  tag: TagIcon,
  section: null,
};
type DeletableScope = EntityScope;
type Editor =
  | {
      mode: 'create' | 'edit';
      kind: EntityKind;
      id?: string;
      name?: string;
      placement?: Placement;
      filter?: SmartFilter;
    }
  | { mode: 'move'; folder: Folder }
  | { mode: 'delete'; target: DeletableScope; name: string };
type DropEdge = 'before' | 'after' | 'inside';
type Mutation = {
  write: () => Promise<unknown>;
  closeEditor?: boolean;
  removed?: EntityScope;
};

const labels = {
  section: t('section'),
  folder: t('folder'),
  tag: t('tag'),
  smart: t('smart folder'),
};
const nameLabels = {
  section: t('Section name'),
  folder: t('Folder name'),
  tag: t('Tag name'),
  smart: t('Smart folder name'),
};
const scopeKey = (scope: Scope) =>
  'id' in scope ? `${scope.kind}:${scope.id}` : scope.kind;

// A drop on a folder row: top quarter before it, bottom quarter after it,
// the middle into it.
const folderEdge = (fraction: number): DropEdge => {
  if (fraction < 0.25) return 'before';
  return fraction > 0.75 ? 'after' : 'inside';
};

export const Sidebar = ({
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
}: SidebarProps) => {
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

  const row = (
    target: Scope,
    name: string,
    options: { actions?: Action[]; prefix?: ReactNode; depth?: number } = {},
  ) => {
    const { actions, prefix, depth = 0 } = options;
    const key = scopeKey(target);
    const selected = scopeKey(scope) === key;
    const canDrag =
      !pending && !editor && 'id' in target && target.kind !== 'tag';
    const expanded = menu === key;
    const actionId = `${idPrefix}-${key}-actions`;
    const Icon = scopeIcons[target.kind];
    return (
      <div
        className={`sidebar-row sidebar-row-${target.kind}${selected ? ' sidebar-row-active' : ''}`}
        data-depth={depth}
        data-drop={drop?.key === key ? drop.edge : undefined}
        onContextMenu={
          actions && !pending && !editor
            ? (event) => {
                event.preventDefault();
                setMenu(key);
              }
            : undefined
        }
        draggable={canDrag}
        onDragStart={
          canDrag && 'id' in target
            ? (event) => {
                event.dataTransfer.effectAllowed = 'move';
                event.dataTransfer.setData('application/x-notex-sidebar', key);
                setMenu(undefined);
                setDrag(target);
              }
            : undefined
        }
        onDragEnd={() => {
          setDrag(undefined);
          setDrop(undefined);
        }}
        onDragOver={(event) => {
          if (!drag) return;
          const edge = dropEdge(event, target);
          if (!dropAction(target, edge)) {
            if (drop) setDrop(undefined);
            return;
          }
          event.preventDefault();
          event.dataTransfer.dropEffect = 'move';
          if (drop?.key !== key || drop.edge !== edge) setDrop({ key, edge });
        }}
        onDragLeave={(event) => {
          if (
            drop?.key === key &&
            !(
              event.relatedTarget instanceof Node &&
              event.currentTarget.contains(event.relatedTarget)
            )
          )
            setDrop(undefined);
        }}
        onDrop={(event) => {
          const action = dropAction(target, dropEdge(event, target));
          if (!action) return;
          event.preventDefault();
          setDrop(undefined);
          setDrag(undefined);
          action();
        }}
      >
        {prefix}
        <button
          type="button"
          className="sidebar-row-label"
          aria-current={selected ? 'page' : undefined}
          onClick={() => {
            setMenu(undefined);
            select(target);
          }}
        >
          {Icon && <Icon aria-hidden="true" />}
          <span>{name}</span>
          {selected && activeCount !== undefined && (
            <span className="sidebar-count" aria-hidden="true">
              {activeCount}
            </span>
          )}
        </button>
        {actions && (
          <MoreButton
            className="sidebar-row-actions"
            aria-label={t('Actions for {name}', { name })}
            aria-expanded={expanded}
            aria-controls={expanded ? actionId : undefined}
            disabled={pending || !!editor}
            onClick={() => setMenu(expanded ? undefined : key)}
          />
        )}
        {actions && expanded && (
          <div
            className="sidebar-menu"
            id={actionId}
            role="group"
            aria-label={t('Actions for {name}', { name })}
          >
            {actions.map(({ label, run, disabled }) => {
              const ActionIcon = actionIcon(label);
              return (
                <MenuItem
                  key={label}
                  onClick={run}
                  disabled={disabled || pending}
                  icon={ActionIcon && <ActionIcon aria-hidden="true" />}
                >
                  {label}
                </MenuItem>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  const createAction = (kind: EntityKind, placement?: Placement): Action => ({
    label: t('New {kind}', { kind: labels[kind] }),
    run: () => open({ mode: 'create', kind, placement }),
  });

  const deleteAction = (target: DeletableScope, name: string): Action => ({
    label: t('Delete'),
    run: () => open({ mode: 'delete', target, name }),
  });

  const renderFolders = (rows: Folder[], depth: number): ReactNode =>
    rows.map((folder) => {
      const { id, name, sectionId } = folder;
      const target = { kind: 'folder', id } as const;
      return (
        <div key={id} className="sidebar-branch">
          {row(target, name, {
            depth,
            actions: [
              createAction('folder', { sectionId, parentId: id }),
              {
                label: t('Rename'),
                run: () => open({ mode: 'edit', kind: 'folder', id, name }),
              },
              {
                label: folder.image ? t('Change image…') : t('Add image…'),
                run: () => {
                  setMenu(undefined);
                  imageTarget.current = id;
                  imageInput.current?.click();
                },
              },
              ...(folder.image
                ? [
                    {
                      label: t('Remove image'),
                      run: () => run(() => repo.setFolderImage(id, null)),
                    },
                  ]
                : []),
              {
                label: t('Move to…'),
                run: () => open({ mode: 'move', folder }),
              },
              deleteAction(target, name),
            ],
          })}
          {!!folder.children.length && (
            <div className="sidebar-children">
              {renderFolders(sorted(folder.children), depth + 1)}
            </div>
          )}
        </div>
      );
    });

  const renderSmart = (sectionId: string | null, depth: number) =>
    smartFolders
      .filter((smart) => smart.sectionId === sectionId)
      .map(({ id, name, filter }) => {
        const target = { kind: 'smart', id } as const;
        return (
          <div key={id}>
            {row(target, name, {
              depth,
              actions: [
                {
                  label: t('Edit'),
                  run: () =>
                    open({
                      mode: 'edit',
                      kind: 'smart',
                      id,
                      name,
                      filter,
                      placement: { sectionId, parentId: null },
                    }),
                },
                deleteAction(target, name),
              ],
            })}
          </div>
        );
      });

  const closeEditor = () => {
    setEditor(undefined);
    setFormError(undefined);
    mutation.reset();
  };

  const renderEditor = () => {
    if (!editor) return null;
    let title: string;
    if (editor.mode === 'delete')
      title = t('Delete {kind}', { kind: labels[editor.target.kind] });
    else if (editor.mode === 'move')
      title = t('Move {name}', { name: editor.folder.name });
    else
      title = t(editor.mode === 'create' ? 'New {kind}' : 'Edit {kind}', {
        kind: labels[editor.kind],
      });
    const submitLabels = { delete: t('Delete'), move: t('Move') };
    const destinations =
      editor.mode === 'move' ? moveDestinations(editor.folder) : [];
    return (
      <form
        className="sidebar-form"
        id={editorId}
        aria-label={title}
        onSubmit={submit}
      >
        <strong>{title}</strong>
        <fieldset disabled={pending}>
          {editor.mode === 'delete' && (
            <>
              <p>Delete “{editor.name}”?</p>
              {editor.target.kind === 'section' && (
                <p>
                  {t('Its folders and smart folders will become unsectioned.')}
                </p>
              )}
              {editor.target.kind === 'tag' && (
                <p>{t('It will be removed from every note that has it.')}</p>
              )}
              {editor.target.kind === 'folder' && (
                <p>
                  {t('Its notes and child folders will move up one level.')}
                </p>
              )}
            </>
          )}
          {editor.mode !== 'delete' &&
            (editor.mode === 'move' ? (
              <label>
                Destination
                <select
                  name="destination"
                  defaultValue={placementKey(editor.folder)}
                >
                  {destinations.map(({ label, placement }) => (
                    <option
                      key={placementKey(placement)}
                      value={placementKey(placement)}
                    >
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <>
                <label>
                  <span className="sr-only">{t('Name')}</span>
                  <input
                    name="name"
                    autoComplete="off"
                    placeholder={nameLabels[editor.kind]}
                    required
                    maxLength={200}
                    defaultValue={editor.name}
                  />
                </label>
                {editor.kind === 'smart' && (
                  <SmartFields
                    sections={sectionsInOrder}
                    tags={tags}
                    sectionId={editor.placement?.sectionId}
                    filter={editor.filter}
                  />
                )}
              </>
            ))}
          {formError && <p role="alert">{formError}</p>}
          <div className="sidebar-form-actions">
            <button type="submit">
              {editor.mode === 'delete' || editor.mode === 'move'
                ? submitLabels[editor.mode]
                : t('Save')}
            </button>
            <button type="button" onClick={closeEditor}>
              {t('Cancel')}
            </button>
          </div>
        </fieldset>
      </form>
    );
  };

  return (
    <nav
      className="sidebar"
      aria-label={t('Notes sidebar')}
      aria-busy={pending}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        if (menu) {
          const activeMenu = document.getElementById(
            `${idPrefix}-${menu}-actions`,
          );
          if (activeMenu?.previousElementSibling instanceof HTMLButtonElement)
            activeMenu.previousElementSibling.focus();
          setMenu(undefined);
        } else if (editor && !pending) {
          closeEditor();
        } else return;
        event.stopPropagation();
      }}
    >
      <div className="sidebar-toolbar">
        {(['section', 'folder', 'tag', 'smart'] as const).map((kind) => {
          const { label, run } = createAction(kind);
          const Icon = createIcons[kind];
          return (
            <button
              type="button"
              key={kind}
              aria-label={label}
              title={label}
              disabled={pending || !!editor}
              onClick={run}
            >
              <Icon aria-hidden="true" />
            </button>
          );
        })}
      </div>
      <input
        ref={imageInput}
        type="file"
        accept="image/*"
        hidden
        aria-hidden="true"
        tabIndex={-1}
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          const id = imageTarget.current;
          event.currentTarget.value = '';
          if (!file || !id) return;
          run(async () => repo.setFolderImage(id, await folderThumbnail(file)));
        }}
      />
      {renderEditor()}
      {mutation.error && (
        <p className="sidebar-error" role="alert">
          {mutation.error instanceof Error
            ? mutation.error.message
            : t('The sidebar change failed.')}{' '}
          <button type="button" onClick={() => mutation.reset()}>
            Dismiss
          </button>
        </p>
      )}
      <div className="sidebar-tree">
        {row({ kind: 'all' }, t('All Notes'))}
        {row({ kind: 'pinned' }, t('Pinned'))}
        {row({ kind: 'trash' }, t('Recently Deleted'))}
        {row({ kind: 'unsectioned' }, t('Unsectioned'), {
          actions: [createAction('folder'), createAction('smart')],
        })}
        {renderFolders(siblings(unsectioned), 0)}
        {renderSmart(null, 0)}
        {sectionsInOrder.map((section) => {
          const { id, name } = section;
          const target = { kind: 'section', id } as const;
          const placement = { sectionId: id, parentId: null };
          const isCollapsed = collapsed.includes(id);
          const childrenId = `${idPrefix}-section-${id}`;
          return (
            <div className="sidebar-branch" key={id}>
              {row(target, name, {
                prefix: (
                  <button
                    type="button"
                    className="sidebar-toggle"
                    aria-label={t(
                      isCollapsed ? 'Expand {name}' : 'Collapse {name}',
                      { name },
                    )}
                    aria-expanded={!isCollapsed}
                    aria-controls={childrenId}
                    onClick={() => {
                      setMenu(undefined);
                      toggleSection(id);
                    }}
                  >
                    <ChevronRight aria-hidden="true" />
                  </button>
                ),
                actions: [
                  createAction('folder', placement),
                  createAction('smart', placement),
                  {
                    label: t('Rename'),
                    run: () =>
                      open({ mode: 'edit', kind: 'section', id, name }),
                  },
                  deleteAction(target, name),
                ],
              })}
              <div
                className="sidebar-children"
                id={childrenId}
                hidden={isCollapsed}
              >
                {!isCollapsed && renderFolders(siblings(placement), 1)}
                {!isCollapsed && renderSmart(id, 1)}
              </div>
            </div>
          );
        })}
        <div className="sidebar-tags" role="group" aria-label={t('Tags')}>
          <div className="sidebar-heading">{t('Tags')}</div>
          {tags.map(({ id, name }) => (
            <div key={id}>
              {row({ kind: 'tag', id }, name, {
                actions: [
                  {
                    label: t('Rename'),
                    run: () => open({ mode: 'edit', kind: 'tag', id, name }),
                  },
                  deleteAction({ kind: 'tag', id }, name),
                ],
              })}
            </div>
          ))}
        </div>
      </div>
    </nav>
  );
};
