import { ChevronRight } from 'lucide-react';
import type { Folder } from '../../data/repository.js';
import { t } from '../../shared/i18n/i18n.js';
import { unsectioned, sorted } from './positions.js';

import { useSidebar } from './hooks/use-sidebar.js';
import { SidebarRow } from './sidebar-row.js';

export const SidebarFolders = ({
  rows,
  depth,
}: {
  rows: Folder[];
  depth: number;
}) => {
  const {
    repo,
    setMenu,
    imageInput,
    imageTarget,
    open,
    run,
    createAction,
    deleteAction,
  } = useSidebar();
  return rows.map((folder) => {
    const { id, name, sectionId } = folder;
    const target = { kind: 'folder', id } as const;
    return (
      <div key={id} className="sidebar-branch">
        <SidebarRow
          target={target}
          name={name}
          options={{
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
          }}
        />
        {!!folder.children.length && (
          <div className="sidebar-children">
            <SidebarFolders rows={sorted(folder.children)} depth={depth + 1} />
          </div>
        )}
      </div>
    );
  });
};

export const SmartRows = ({
  sectionId,
  depth,
}: {
  sectionId: string | null;
  depth: number;
}) => {
  const { open, deleteAction, smartFolders } = useSidebar();
  return smartFolders
    .filter((smart) => smart.sectionId === sectionId)
    .map(({ id, name, filter }) => {
      const target = { kind: 'smart', id } as const;
      return (
        <div key={id}>
          <SidebarRow
            target={target}
            name={name}
            options={{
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
            }}
          />
        </div>
      );
    });
};

/** All Notes, All Lists, Pinned, Recently Deleted, then sections, folders and tags. */
export const SidebarTree = () => {
  const {
    setMenu,
    idPrefix,
    sectionsInOrder,
    siblings,
    open,
    createAction,
    deleteAction,
    tags,
    collapsed,
    toggleSection,
  } = useSidebar();
  return (
    <div className="sidebar-tree">
      <SidebarRow target={{ kind: 'all' }} name={t('All Notes')} />
      <SidebarRow target={{ kind: 'allLists' }} name={t('All Lists')} />
      <SidebarRow target={{ kind: 'pinned' }} name={t('Pinned')} />
      <SidebarRow target={{ kind: 'trash' }} name={t('Recently Deleted')} />
      <SidebarRow
        target={{ kind: 'unsectioned' }}
        name={t('Unsectioned')}
        options={{
          actions: [createAction('folder'), createAction('smart')],
        }}
      />
      <SidebarFolders rows={siblings(unsectioned)} depth={0} />
      <SmartRows sectionId={null} depth={0} />
      {sectionsInOrder.map((section) => {
        const { id, name } = section;
        const target = { kind: 'section', id } as const;
        const placement = { sectionId: id, parentId: null };
        const isCollapsed = collapsed.includes(id);
        const childrenId = `${idPrefix}-section-${id}`;
        return (
          <div className="sidebar-branch" key={id}>
            <SidebarRow
              target={target}
              name={name}
              options={{
                // A section's name opens or closes it, like its arrow.
                pick: () => toggleSection(id),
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
              }}
            />
            <div
              className="sidebar-children"
              id={childrenId}
              hidden={isCollapsed}
            >
              {!isCollapsed && (
                <SidebarFolders rows={siblings(placement)} depth={1} />
              )}
              {!isCollapsed && <SmartRows sectionId={id} depth={1} />}
            </div>
          </div>
        );
      })}
      <div className="sidebar-tags" role="group" aria-label={t('Tags')}>
        <div className="sidebar-heading">{t('Tags')}</div>
        {tags.map(({ id, name }) => (
          <div key={id}>
            <SidebarRow
              target={{ kind: 'tag', id }}
              name={name}
              options={{
                actions: [
                  {
                    label: t('Rename'),
                    run: () => open({ mode: 'edit', kind: 'tag', id, name }),
                  },
                  deleteAction({ kind: 'tag', id }, name),
                ],
              }}
            />
          </div>
        ))}
      </div>
    </div>
  );
};
