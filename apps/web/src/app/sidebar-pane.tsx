import { Sidebar } from '../features/sidebar/sidebar.js';
import { t } from '../shared/i18n/i18n.js';
import { useWorkspace } from './hooks/use-workspace.js';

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
  } = useWorkspace();
  return (
    <aside
      className="pane sidebar"
      data-hidden={!panes.sidebar}
      aria-label={t('Folders and views')}
    >
      <Sidebar
        scope={scope}
        select={selectScope}
        sections={sections.data ?? []}
        folders={folders.data ?? []}
        tags={tags.data ?? []}
        smartFolders={smart.data ?? []}
        collapsed={panes.collapsed}
        activeCount={!q && notes.isSuccess ? rows.length : undefined}
        toggleSection={panes.toggleSection}
        changed={structuralChange}
      />
    </aside>
  );
};
