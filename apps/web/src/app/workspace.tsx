import { WorkspaceContext } from './workspace-context.js';
import { SidebarPane } from './sidebar-pane.js';
import { WorkspaceSelection } from './workspace-selection.js';
import { ResizableNoteList } from './resizable-note-list.js';
import { desktop } from '../platform/desktop.js';
import { DesktopUpdateBanner } from '../platform/desktop-update.js';
import { AppBar } from './app-bar/app-bar.js';
import { WorkspaceNotices } from './workspace-notices.js';
import { EditorPane } from './editor-pane.js';
import { NotesColumn } from './notes-column/notes-column.js';
import { isPhoneLayout } from '../shared/layout.js';
import { NoteDialogs, WorkspaceDialogs } from './workspace-dialogs.js';
import {
  useWorkspaceState,
  type WorkspaceProps,
} from './hooks/use-workspace-state.js';

export const Workspace = (props: WorkspaceProps) => {
  const workspace = useWorkspaceState(props);
  const { panes, drafts, editorPane, showSelection } = workspace;
  return (
    <WorkspaceContext value={workspace}>
      <div className="workspace" data-mobile={panes.mobile}>
        <AppBar />
        {desktop && <DesktopUpdateBanner drafts={drafts} />}
        <WorkspaceDialogs />
        <WorkspaceNotices />
        <div className="panes" data-mobile={panes.mobile}>
          <SidebarPane />
          <ResizableNoteList hidden={!panes.list} editorRef={editorPane}>
            <NotesColumn />
          </ResizableNoteList>
          <EditorPane />
          {showSelection && isPhoneLayout() && (
            <div className="selection-bar">
              <WorkspaceSelection />
            </div>
          )}
          <NoteDialogs />
        </div>
      </div>
    </WorkspaceContext>
  );
};
