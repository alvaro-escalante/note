import {
  LogOut,
  Redo2,
  RefreshCw,
  SlidersHorizontal,
  Undo2,
} from 'lucide-react';
import { MoreIcon } from '../../shared/menu/menu.js';
import { t } from '../../shared/i18n/i18n.js';
import { useState } from 'react';
import { useEditorHistory } from '../../features/editor/hooks/use-editor-history.js';
import { useEditorUndo } from '../../features/editor/hooks/use-editor-undo.js';
import { isPhoneLayout } from '../../shared/layout.js';
import { ToolbarPopover } from '../toolbar.js';
import { useWorkspace } from '../hooks/use-workspace.js';

/** The app bar's "..." menu, with the phone's Undo button beside it. */
export const WorkspaceMenu = () => {
  const { panes, kind, engine, sync, flush, setSettingsOpen, signOut, busy } =
    useWorkspace();
  const editorShown = panes.mobile === 'editor';
  // Set when this device syncs: Sync now.
  const syncNow = engine && {
    now: () => void flush(),
    disabled: sync.status === 'syncing' || sync.status === 'auth',
  };
  const openSettings = () => setSettingsOpen(true);
  const signingOut = busy;
  const [open, setOpen] = useState(false);
  // Undo and Redo in the menu, for phones without a keyboard.
  const history = useEditorHistory(open && editorShown);
  // The Undo button left of the "..." on the phone editor screen.
  const phoneUndo = useEditorUndo(
    editorShown && isPhoneLayout() && kind === 'note',
  );
  return (
    <div className="toolbar-group workspace-more">
      {phoneUndo.available && (
        <button
          className="toolbar-icon phone-undo"
          aria-label={t('Undo')}
          title={t('Undo')}
          disabled={!phoneUndo.canUndo}
          onClick={phoneUndo.undo}
        >
          <Undo2 aria-hidden="true" />
        </button>
      )}
      <ToolbarPopover
        label={t('More workspace options')}
        icon={<MoreIcon />}
        onOpenChange={setOpen}
      >
        {history.available && (
          <>
            <button
              className="menu-item phone-only"
              onClick={history.undo}
              disabled={!history.canUndo}
            >
              <Undo2 aria-hidden="true" />
              {t('Undo')}
            </button>
            <button
              className="menu-item phone-only"
              onClick={history.redo}
              disabled={!history.canRedo}
            >
              <Redo2 aria-hidden="true" />
              {t('Redo')}
            </button>
            <hr className="menu-separator phone-only" />
          </>
        )}
        {syncNow && (
          <button
            className="menu-item"
            onClick={syncNow.now}
            disabled={syncNow.disabled}
          >
            <RefreshCw aria-hidden="true" />
            {t('Sync now')}
          </button>
        )}
        <hr className="menu-separator" />
        <button
          className="menu-item"
          onClick={(event) => {
            event.currentTarget
              .closest<HTMLElement>('[popover]')
              ?.hidePopover();
            openSettings();
          }}
        >
          <SlidersHorizontal aria-hidden="true" />
          {t('Settings')}
        </button>
        <hr className="menu-separator" />
        <button
          className="menu-item sign-out"
          disabled={signingOut}
          onClick={signOut}
        >
          <LogOut aria-hidden="true" />
          {t('Sign out')}
        </button>
      </ToolbarPopover>
    </div>
  );
};
