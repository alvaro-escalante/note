import { Suspense, type ComponentProps, type ReactNode } from 'react';
import { type NoteSummary } from '../data/repository.js';
import {
  LockPasswordDialog,
  type LockPrompt,
} from '../features/lock/password-dialog.js';
import {
  ConfirmDeleteDialog,
  type DeleteRequest,
} from '../features/notes/confirm-delete.js';
import { NoteMenu, type NoteMenuTarget } from '../features/notes/note-menu.js';
import { SettingsDialog } from '../features/settings/settings-dialog.js';
import { t } from '../shared/i18n/i18n.js';
import { WhatsNewDialog } from './lazy-views.js';

/** Settings and What's new, over the whole workspace. */
export const WorkspaceDialogs = ({
  settingsOpen,
  setSettingsOpen,
  whatsNewOpen,
  setWhatsNewOpen,
  settings,
}: {
  // 'import': only the Import section, from the Mac app's File menu.
  settingsOpen: boolean | 'import';
  setSettingsOpen: (open: boolean) => void;
  whatsNewOpen: boolean;
  setWhatsNewOpen: (open: boolean) => void;
  settings: Omit<
    ComponentProps<typeof SettingsDialog>,
    'only' | 'onWhatsNew' | 'close'
  >;
}) => (
  <>
    {settingsOpen && (
      <SettingsDialog
        {...settings}
        only={settingsOpen === 'import' ? 'import' : undefined}
        onWhatsNew={() => {
          setSettingsOpen(false);
          setWhatsNewOpen(true);
        }}
        close={() => setSettingsOpen(false)}
      />
    )}
    {whatsNewOpen && (
      <Suspense fallback={null}>
        <WhatsNewDialog close={() => setWhatsNewOpen(false)} />
      </Suspense>
    )}
  </>
);

/** The lock password prompt, the delete confirmation and a note's menu. */
export const NoteDialogs = ({
  lockPrompt,
  deleteRequest,
  closeDelete,
  menu,
  menuNote,
  closeMenu,
  actions,
}: {
  lockPrompt?: LockPrompt;
  deleteRequest?: DeleteRequest;
  closeDelete: () => void;
  menu?: NoteMenuTarget;
  menuNote?: NoteSummary;
  closeMenu: () => void;
  actions: (note: NoteSummary) => ReactNode;
}) => (
  <>
    {lockPrompt && <LockPasswordDialog prompt={lockPrompt} />}
    {deleteRequest && (
      <ConfirmDeleteDialog request={deleteRequest} close={closeDelete} />
    )}
    {menu && menuNote && (
      <NoteMenu
        key={menu.id}
        target={menu}
        label={t('Actions for {name}', {
          name: menuNote.title || t('Untitled note'),
        })}
        close={closeMenu}
      >
        {actions(menuNote)}
      </NoteMenu>
    )}
  </>
);
