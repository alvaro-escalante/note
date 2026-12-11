import {
  LogOut,
  Redo2,
  RefreshCw,
  SlidersHorizontal,
  Trash2,
  Undo2,
} from 'lucide-react';
import { MoreIcon } from '../../shared/menu/menu.js';
import { t } from '../../shared/i18n/i18n.js';
import { memo, useState } from 'react';
import { useEditorHistory } from '../../features/editor/hooks/use-editor-history.js';
import { useEditorUndo } from '../../features/editor/hooks/use-editor-undo.js';
import { ToolbarPopover } from '../toolbar.js';

type WorkspaceMenuProps = {
  /** The phone shows the editor screen. */
  editorShown: boolean;
  /** The phone layout with a note open: the Undo button shows. */
  phoneNote: boolean;
  /** Set when this device syncs: Sync now. */
  syncNow?: { now: () => void; disabled: boolean };
  openSettings: () => void;
  signOut: () => void;
  signingOut: boolean;
  /** Set on the phone with a note open: Delete, asked first. */
  deleteNote?: () => void;
};

/** Closes the menu around a clicked item. */
const closeMenu = (item: HTMLElement) =>
  item.closest<HTMLElement>('[popover]')?.hidePopover();

const WorkspaceMenuView = ({
  editorShown,
  phoneNote,
  syncNow,
  openSettings,
  signOut,
  signingOut,
  deleteNote,
}: WorkspaceMenuProps) => {
  const [open, setOpen] = useState(false);
  // Undo and Redo in the menu, for phones without a keyboard.
  const history = useEditorHistory(open && editorShown);
  // The Undo button left of the "..." on the phone editor screen.
  const phoneUndo = useEditorUndo(editorShown && phoneNote);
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
        {deleteNote && (
          <>
            <button
              className="menu-item"
              onClick={(event) => {
                closeMenu(event.currentTarget);
                deleteNote();
              }}
            >
              <Trash2 aria-hidden="true" />
              {t('Delete')}
            </button>
            <hr className="menu-separator" />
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
            closeMenu(event.currentTarget);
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

/**
 * The app bar's "..." menu, with the phone's Undo button beside it.
 * Memoized: the app bar re-renders on every note switch, the menu only
 * when its own props change.
 */
export const WorkspaceMenu = memo(WorkspaceMenuView);
