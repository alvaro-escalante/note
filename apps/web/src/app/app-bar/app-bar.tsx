import branding from '../../../../desktop/src/shared/branding.json' with { type: 'json' };
import { ChevronLeft, ChevronRight, PanelLeft, Rows3 } from 'lucide-react';
import { useMemo } from 'react';
import { t } from '../../shared/i18n/i18n.js';
import { AttachmentsIcon } from '../../features/attachments/attachments-icon.js';
import type { usePanes } from '../panes.js';
import { useWorkspace } from '../hooks/use-workspace.js';
import { canGo } from '../../features/notes/note-history.js';
import { WorkspaceMenu } from './workspace-menu.js';
import { isPhoneLayout } from '../../shared/layout.js';
import { useStableCallback } from '../../shared/hooks/use-stable-callback.js';
import { usePhoneLayout } from '../../shared/hooks/use-phone-layout.js';
import { SearchField } from '../search/search-field.js';

type Panes = ReturnType<typeof usePanes.getState>;

const mobileBackLabel = (pane: Panes['mobile'], kind?: string) => {
  if (pane !== 'editor') return t('Folders');
  return kind === 'list' ? t('Lists') : t('Notes');
};

/** The bar across the top: pane toggles, Back/Forward, Attachments, search. */
export const AppBar = () => {
  const {
    panes,
    kind,
    noteHistory,
    travel,
    attachments: service,
    attachmentsRoute,
    engine,
    sync,
    flush,
    setSettingsOpen,
    signOut,
    busy,
    selected,
    requestDelete,
  } = useWorkspace();
  // Phones show the search at the top of the notes column instead.
  const phone = usePhoneLayout();
  const canBack = canGo(noteHistory, -1);
  const canForward = canGo(noteHistory, 1);
  // Set where attachments are kept: the Attachments toggle.
  const attachments = service && {
    open: kind === 'attachments',
    toggle:
      kind === 'attachments' ? attachmentsRoute.close : attachmentsRoute.open,
  };
  const syncDisabled = sync.status === 'syncing' || sync.status === 'auth';
  const syncNow = useStableCallback(() => void flush());
  const openSettings = useStableCallback(() => setSettingsOpen(true));
  const stableSignOut = useStableCallback(signOut);
  // Phones: Delete in the "..." menu while a note is open; it asks first,
  // then goes back to the notes column.
  const openNote = selected.data;
  const deleteOpenNote = useStableCallback(() => {
    if (openNote) requestDelete([openNote], !!openNote.deletedAt);
  });
  // Kept while its inputs hold, so the memoized menu skips the render.
  const menuSync = useMemo(
    () => (engine ? { now: syncNow, disabled: syncDisabled } : undefined),
    [engine, syncNow, syncDisabled],
  );
  return (
    <header className="app-bar">
      <strong className="app-brand">
        <img src="/icon-192.png" alt="" width={28} height={28} />
        {branding.APP_NAME}
      </strong>
      <div
        className="toolbar-group desktop-toggle"
        role="group"
        aria-label="Panes"
      >
        <button
          className="toolbar-icon"
          aria-label="Sidebar"
          title="Sidebar"
          aria-pressed={panes.sidebar}
          onClick={() => panes.toggle('sidebar')}
        >
          <PanelLeft aria-hidden="true" />
        </button>
        <button
          className="toolbar-icon"
          aria-label={t('Note list')}
          title={t('Note list')}
          aria-pressed={panes.list}
          onClick={() => panes.toggle('list')}
        >
          <Rows3 aria-hidden="true" />
        </button>
      </div>
      <div
        className="toolbar-group desktop-toggle"
        role="group"
        aria-label={t('Note history')}
      >
        <button
          className="toolbar-icon"
          aria-label={t('Back')}
          title={t('Back')}
          disabled={!canBack}
          onClick={() => travel(-1)}
        >
          <ChevronLeft aria-hidden="true" />
        </button>
        <button
          className="toolbar-icon"
          aria-label={t('Forward')}
          title={t('Forward')}
          disabled={!canForward}
          onClick={() => travel(1)}
        >
          <ChevronRight aria-hidden="true" />
        </button>
      </div>
      <button
        className="mobile-back"
        onClick={() =>
          panes.show(panes.mobile === 'editor' ? 'list' : 'sidebar')
        }
        hidden={panes.mobile === 'sidebar'}
        aria-label={
          panes.mobile === 'editor' ? t('Back to notes') : t('Back to folders')
        }
      >
        <ChevronLeft aria-hidden="true" />
        {mobileBackLabel(panes.mobile, kind)}
      </button>
      {attachments && (
        <div className="toolbar-group app-attachments">
          <button
            className="toolbar-icon"
            aria-label={t('Attachments')}
            title={t('Attachments')}
            aria-pressed={attachments.open}
            onClick={attachments.toggle}
          >
            <AttachmentsIcon />
          </button>
        </div>
      )}
      <WorkspaceMenu
        editorShown={panes.mobile === 'editor'}
        phoneNote={isPhoneLayout() && kind === 'note'}
        syncNow={menuSync}
        openSettings={openSettings}
        signOut={stableSignOut}
        signingOut={busy}
        deleteNote={
          phone && kind === 'note' && openNote ? deleteOpenNote : undefined
        }
      />
      {!phone && <SearchField />}
    </header>
  );
};
