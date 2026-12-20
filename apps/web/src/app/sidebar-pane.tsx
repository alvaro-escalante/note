import { Sidebar } from '../features/sidebar/sidebar.js';
import { t } from '../shared/i18n/i18n.js';
import { useWorkspace } from './hooks/use-workspace.js';
import { useStableCallback } from '../shared/hooks/use-stable-callback.js';

const none: never[] = [];

/** The sidebar: sections, folders, tags and smart folders. */
export const SidebarPane = () => {
  const {
    panes,
    scope,
    selectScope,
    sections,
    folders,
    tags,
    smart,
    q,
    notes,
    rows,
    structuralChange,
    setDeleteRequest,
    removeNotes,
    verifyLock,
  } = useWorkspace();
  const select = useStableCallback(selectScope);
  const changed = useStableCallback(structuralChange);
  const remove = useStableCallback(removeNotes);
  const verify = useStableCallback(verifyLock);
  return (
    <aside
      className="pane sidebar"
      data-hidden={!panes.sidebar}
      aria-label={t('Folders and views')}
    >
      <Sidebar
        scope={scope}
        select={select}
        sections={sections.data ?? none}
        folders={folders.data ?? none}
        tags={tags.data ?? none}
        smartFolders={smart.data ?? none}
        collapsed={panes.collapsed}
        activeCount={
          !q && notes.isSuccess && scope.kind !== 'allLists'
            ? rows.length
            : undefined
        }
        toggleSection={panes.toggleSection}
        changed={changed}
        confirmDelete={setDeleteRequest}
        removeNotes={remove}
        verifyLock={verify}
      />
    </aside>
  );
};
