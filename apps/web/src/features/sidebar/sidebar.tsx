import { rename, reorder, smartFilter, type SmartFilter } from '@note/shared';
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

type Placement = Pick<Folder, 'parentId' | 'sectionId'>;
type Positioned = Pick<Folder, 'id' | 'position'>;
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
const maxPosition = reorder.shape.position.maxValue ?? 2_147_483_647;
const step = 10;
const unsectioned = { sectionId: null, parentId: null };
const scopeKey = (scope: Scope) =>
  'id' in scope ? `${scope.kind}:${scope.id}` : scope.kind;
const placementOf = ({ sectionId, parentId }: Folder): Placement => ({
  sectionId,
  parentId,
});
const samePlacement = (a: Placement, b: Placement) =>
  a.sectionId === b.sectionId && a.parentId === b.parentId;
const placementKey = ({ sectionId, parentId }: Placement) =>
  parentId ? `folder:${parentId}` : `root:${sectionId ?? ''}`;
const sorted = <T extends Positioned>(rows: T[]) =>
  [...rows].sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));
const appendPosition = (rows: Positioned[]) =>
  Math.min(maxPosition, (rows.at(-1)?.position ?? -step) + step);

const positionUpdates = (
  rows: Positioned[],
  item: Positioned,
  index: number,
  forcePosition = false,
) => {
  const peers = rows.filter(({ id }) => id !== item.id);
  if (!forcePosition && rows.findIndex(({ id }) => id === item.id) === index)
    return [];
  const before = peers[index - 1]?.position ?? -1;
  const after = peers[index]?.position ?? maxPosition + 1;
  if (after - before > 1) {
    const position =
      index === peers.length
        ? appendPosition(peers)
        : Math.floor((before + after) / 2);
    return position === item.position ? [] : [{ id: item.id, position }];
  }
  // The API sets individual integer positions, so tight or tied positions need respacing.
  peers.splice(index, 0, item);
  return peers.flatMap(({ id, position }, i) =>
    position === i * step ? [] : [{ id, position: i * step }],
  );
};

const dateInput = (instant?: string) => {
  if (!instant) return '';
  const date = new Date(instant);
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local
    .toISOString()
    .slice(0, 23)
    .replace(/(?:\.000|(\.\d*?[1-9])0+)$/, '$1');
};

const readRange = (
  data: FormData,
  key: 'edited' | 'created',
  initial?: SmartFilter,
) => {
  const read = (edge: 'from' | 'to') => {
    const value = String(data.get(`${key}-${edge}`) ?? '');
    if (!value) return undefined;
    const original = initial?.[key]?.[edge];
    return original &&
      new Date(dateInput(original)).getTime() === new Date(value).getTime()
      ? original
      : new Date(value).toISOString();
  };
  const from = read('from');
  const to = read('to');
  return from || to ? { from, to } : undefined;
};

const SmartFields = ({
  sections,
  tags,
  sectionId,
  filter,
}: {
  sections: Section[];
  tags: Tag[];
  sectionId?: string | null;
  filter?: SmartFilter;
}) => {
  const unavailable =
    filter?.tags?.filter((id) => !tags.some((tag) => tag.id === id)) ?? [];
  return (
    <>
      <label>
        Section
        <select name="section" defaultValue={sectionId ?? ''}>
          <option value="">{t('Unsectioned')}</option>
          {sections.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Contains text{' '}
        <input name="text" maxLength={500} defaultValue={filter?.text} />
      </label>
      <label>
        {t('Pinned state')}
        <select
          name="pinned"
          defaultValue={
            filter?.pinned === undefined ? '' : String(filter.pinned)
          }
        >
          <option value="">{t('Any')}</option>
          <option value="true">{t('Pinned only')}</option>
          <option value="false">{t('Unpinned only')}</option>
        </select>
      </label>
      <fieldset>
        <legend>{t('Require all selected tags')}</legend>
        {!tags.length && !unavailable.length && <span>{t('No tags yet')}</span>}
        {tags.map(({ id, name }) => (
          <label key={id}>
            <input
              type="checkbox"
              name="tags"
              value={id}
              defaultChecked={filter?.tags?.includes(id)}
            />{' '}
            {name}
          </label>
        ))}
        {unavailable.map((id) => (
          <label key={id}>
            <input type="checkbox" name="tags" value={id} defaultChecked />{' '}
            Unavailable tag ({id})
          </label>
        ))}
      </fieldset>
      {(['created', 'edited'] as const).map((key) => (
        <fieldset key={key}>
          <legend>
            {key === 'created' ? 'Created' : 'Edited'} (local time)
          </legend>
          <label>
            From{' '}
            <input
              type="datetime-local"
              step="0.001"
              name={`${key}-from`}
              defaultValue={dateInput(filter?.[key]?.from)}
            />
          </label>
          <label>
            To{' '}
            <input
              type="datetime-local"
              step="0.001"
              name={`${key}-to`}
              defaultValue={dateInput(filter?.[key]?.to)}
            />
          </label>
        </fieldset>
      ))}
    </>
  );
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

  const siblings = ({ sectionId, parentId }: Placement) => {
    return sorted(
      parentId
        ? (byId.get(parentId)?.children ?? [])
        : folders.filter((row) => row.sectionId === sectionId),
    );
  };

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
      const remove =
        target.kind === 'section'
          ? repo.deleteSection
          : target.kind === 'folder'
            ? repo.deleteFolder
            : target.kind === 'tag'
              ? repo.deleteTag
              : repo.deleteSmartFolder;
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
    if (target.kind === 'folder')
      return fraction < 0.25 ? 'before' : fraction > 0.75 ? 'after' : 'inside';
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

  const createAction = (kind: EntityKind, placement?: Placement): Action => {
    return {
      label: t('New {kind}', { kind: labels[kind] }),
      run: () => open({ mode: 'create', kind, placement }),
    };
  };

  const deleteAction = (target: DeletableScope, name: string): Action => {
    return {
      label: t('Delete'),
      run: () => open({ mode: 'delete', target, name }),
    };
  };

  const renderFolders = (rows: Folder[], depth: number): ReactNode => {
    return rows.map((folder) => {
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
  };

  const renderSmart = (sectionId: string | null, depth: number) => {
    return smartFolders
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
  };

  const closeEditor = () => {
    setEditor(undefined);
    setFormError(undefined);
    mutation.reset();
  };

  const renderEditor = () => {
    if (!editor) return null;
    const title =
      editor.mode === 'delete'
        ? t('Delete {kind}', { kind: labels[editor.target.kind] })
        : editor.mode === 'move'
          ? t('Move {name}', { name: editor.folder.name })
          : t(editor.mode === 'create' ? 'New {kind}' : 'Edit {kind}', {
              kind: labels[editor.kind],
            });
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
          {editor.mode === 'delete' ? (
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
          ) : editor.mode === 'move' ? (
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
          )}
          {formError && <p role="alert">{formError}</p>}
          <div className="sidebar-form-actions">
            <button type="submit">
              {editor.mode === 'delete'
                ? t('Delete')
                : editor.mode === 'move'
                  ? t('Move')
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
