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

/** The app bar's "..." menu, with the phone's Undo button beside it. */
export const WorkspaceMenu = ({
  editorShown,
  noteShown,
  sync,
  openSettings,
  signOut,
  signingOut,
}: {
  /** The editor is the pane shown on a phone. */
  editorShown: boolean;
  /** The route shows a note (not a list or attachments). */
  noteShown: boolean;
  /** Set when this device syncs: Sync now. */
  sync?: { now: () => void; disabled: boolean };
  openSettings: () => void;
  signOut: () => void;
  signingOut: boolean;
}) => {
  const [open, setOpen] = useState(false);
  // Undo and Redo in the menu, for phones without a keyboard.
  const history = useEditorHistory(open && editorShown);
  // The Undo button left of the "..." on the phone editor screen.
  const phoneUndo = useEditorUndo(editorShown && isPhoneLayout() && noteShown);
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
        {sync && (
          <button
            className="menu-item"
            onClick={sync.now}
            disabled={sync.disabled}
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
