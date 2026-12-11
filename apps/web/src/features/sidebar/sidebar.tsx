import { memo } from 'react';
import { folderThumbnail } from './folder-image.js';
import { t } from '../../shared/i18n/i18n.js';
import { createIcons, type SidebarProps } from './model.js';

import { SidebarContext } from './sidebar-context.js';
import { useSidebarState } from './hooks/use-sidebar-state.js';
import { SidebarForm } from './sidebar-form.js';
import { SidebarTree } from './sidebar-tree.js';

const SidebarView = (props: SidebarProps) => {
  const sidebar = useSidebarState(props);
  const {
    repo,
    menu,
    setMenu,
    editor,
    idPrefix,
    imageInput,
    imageTarget,
    mutation,
    pending,
    run,
    createAction,
    closeEditor,
  } = sidebar;
  return (
    <SidebarContext value={sidebar}>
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
            run(async () =>
              repo.setFolderImage(id, await folderThumbnail(file)),
            );
          }}
        />
        <SidebarForm />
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
        <SidebarTree />
      </nav>
    </SidebarContext>
  );
};

/** Memoized: the workspace re-renders on every note switch, the sidebar
 * only when its own props change. */
export const Sidebar = memo(SidebarView);
