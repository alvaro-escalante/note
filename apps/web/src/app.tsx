import { id as uuid } from '@notex/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Ellipsis,
  PanelLeft,
  Pin,
  Rows3,
  Search,
  SquarePen,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Navigate,
  Route,
  Routes,
  useNavigate,
  useParams,
} from 'react-router-dom';
import { useRepository } from './data/context.js';
import {
  ApiError,
  type Folder,
  type Note,
  type NoteFilters,
  type NoteSort,
  type NoteSummary,
  type Tag,
} from './data/repository.js';
import { Drafts } from './editor/drafts.js';
import { emptyBody, NoteEditor } from './editor/note-editor.js';
import { usePanes } from './panes.js';
import { ResizableNoteList } from './resizable-note-list.js';
import { Sidebar, type Scope } from './sidebar.js';
import { Snippet } from './snippet.js';
import { useSync, type SyncRuntime } from './data/use-sync.js';
import { AttachmentService, AttachmentsView } from './attachments/index.js';
import type { LocalRepository } from './data/localRepository.js';
import { desktop, DesktopPreferences } from './desktop.js';
import { DesktopUpdateBanner } from './desktop-update.js';
import { ToolbarPopover } from './toolbar.js';

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : 'Something went wrong.';
const unauthorized = (error: unknown) =>
  error instanceof ApiError && error.status === 401;
const notePath = (id: string) => `/app/note/${id}`;
const title = (note: NoteSummary) => note.title || 'Untitled note';

export function App({ local }: { local?: LocalRepository } = {}) {
  const repo = useRepository();
  const client = useQueryClient();
  const session = useQuery({
    queryKey: ['session'],
    queryFn: () => repo.me(),
    staleTime: Infinity,
    retry: (count, error) => !unauthorized(error) && count < 2,
  });
  useEffect(
    () =>
      local?.observeSession(() => {
        void client.invalidateQueries({ queryKey: ['session'], exact: true });
      }),
    [local, client],
  );
  if ((!session.data || local) && unauthorized(session.error))
    return (
      <LoginForm onLogin={(user) => client.setQueryData(['session'], user)} />
    );
  if (!session.data && session.isError)
    return (
      <main className="login">
        <p role="alert">{errorText(session.error)}</p>
        <button onClick={() => void session.refetch()}>Retry</button>
      </main>
    );
  if (!session.data) return <main className="login">Loading Notes...</main>;
  return (
    <Routes>
      <Route
        path="/app/:kind?/:noteId?"
        element={
          local ? (
            <LocalWorkspace
              key={session.data.id}
              local={local}
              account={session.data.id}
            />
          ) : (
            <Workspace />
          )
        }
      />
      <Route path="*" element={<Navigate to="/app" replace />} />
    </Routes>
  );
}

function LoginForm({
  onLogin,
}: {
  onLogin: (
    user: Awaited<ReturnType<ReturnType<typeof useRepository>['me']>>,
  ) => void;
}) {
  const repo = useRepository();
  const login = useMutation({
    mutationFn: (input: Parameters<typeof repo.login>[0]) => repo.login(input),
    onSuccess: onLogin,
  });
  return (
    <main className="login">
      <DesktopPreferences />
      {desktop && <DesktopUpdateBanner />}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          login.mutate({
            email: String(data.get('email')),
            password: String(data.get('password')),
          });
        }}
      >
        <h1 className="app-brand">
          <img src="/icon-192.png" alt="" width={56} height={56} />
          Notes
        </h1>
        <label>
          Email{' '}
          <input required name="email" type="email" autoComplete="username" />
        </label>
        <label>
          Password{' '}
          <input
            required
            name="password"
            type="password"
            autoComplete="current-password"
          />
        </label>
        <button disabled={login.isPending}>Sign in</button>
        {login.isError && <p role="alert">{errorText(login.error)}</p>}
      </form>
    </main>
  );
}

function filters(scope: Scope): NoteFilters {
  switch (scope.kind) {
    case 'pinned':
      return { pinned: true };
    case 'trash':
      return { deleted: true };
    case 'unsectioned':
      return { sectionId: null };
    case 'section':
      return { sectionId: scope.id };
    case 'folder':
      return { folderId: scope.id };
    case 'tag':
      return { tagId: scope.id };
    default:
      return {};
  }
}

const sorts: Record<NoteSort, (a: NoteSummary, b: NoteSummary) => number> = {
  edited: (a, b) => Date.parse(b.editedAt) - Date.parse(a.editedAt),
  created: (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
  title: (a, b) => title(a).localeCompare(title(b)),
};

function LocalWorkspace({
  local,
  account,
}: {
  local: LocalRepository;
  account: string;
}) {
  const [binding, setBinding] = useState<{
    runtime: SyncRuntime;
    attachments: AttachmentService;
    uploads: (signal: AbortSignal) => Promise<void>;
  }>();
  const [failure, setFailure] = useState<string>();
  useEffect(() => {
    let active = true;
    let generation = 0;
    const unsubscribe = local.observeSession(() => {
      const current = ++generation;
      void Promise.all([local.bindSync(), local.database()]).then(
        ([bound, db]) => {
          if (!active || current !== generation) return;
          const runtime: SyncRuntime = {
            ...bound,
            account,
            observeLocalWrites: (listener) =>
              local.observeLocalWrites(listener),
            pendingCount: async () =>
              (await bound.pendingCount()) +
              (await db.pendingAttachments
                .filter(
                  (row) => row.blob !== undefined || row.terminate === true,
                )
                .count()),
          };
          let authError = false;
          const attachments = new AttachmentService({
            db,
            noteOnServer: (id) => local.noteOnServer(id, db),
            onUnauthorized: () => {
              authError = true;
            },
            onUploaded: () => window.dispatchEvent(new Event('notex-upload')),
            onQueueChanged: () =>
              window.dispatchEvent(new Event('notex-upload')),
          });
          setBinding({
            runtime,
            attachments,
            uploads: async (signal) => {
              authError = false;
              await attachments.drain(signal);
              if (authError)
                throw new ApiError(401, 'Sign in again to upload attachments.');
            },
          });
          setFailure(undefined);
        },
        (error: unknown) => {
          if (!active || current !== generation) return;
          setBinding(undefined);
          if (!unauthorized(error)) setFailure(errorText(error));
        },
      );
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [local, account]);
  if (!binding)
    return (
      <main className="login">
        {failure ? <p role="alert">{failure}</p> : 'Opening local notes...'}
      </main>
    );
  return <Workspace {...binding} />;
}

function Workspace({
  runtime,
  uploads,
  attachments,
}: {
  runtime?: SyncRuntime;
  uploads?: (signal: AbortSignal) => Promise<void>;
  attachments?: AttachmentService;
}) {
  const { noteId: rawId, kind } = useParams();
  const noteId = kind === 'note' ? uuid.safeParse(rawId).data : undefined;
  const navigate = useNavigate();
  const repo = useRepository();
  const client = useQueryClient();
  const panes = usePanes();
  const { engine, state: sync, storageWarning } = useSync(runtime, uploads);
  const [scope, setScope] = useState<Scope>({ kind: 'all' });
  const [sort, setSort] = useState<NoteSort>('edited');
  const [search, setSearch] = useState('');
  const [searchPage, setSearchPage] = useState(0);
  const [menu, setMenu] = useState<string>();
  const [actionError, setActionError] = useState('');
  const [focusNote, setFocusNote] = useState<string>();
  const [toolbarHost, setToolbarHost] = useState<HTMLDivElement | null>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const editorPane = useRef<HTMLElement>(null);
  const updateLists = useCallback(() => {
    for (const key of ['notes', 'search', 'backlinks', 'link-picker'])
      void client.invalidateQueries({ queryKey: [key] });
  }, [client]);
  const [drafts] = useState(
    () =>
      new Drafts(repo, (note) => {
        const queryKey = ['note', note.id];
        // A liveQuery-triggered read may have captured the pre-save body.
        void client.cancelQueries({ queryKey, exact: true });
        client.setQueryData<Note>(queryKey, (cached) =>
          !cached || BigInt(note.serverSeq) >= BigInt(cached.serverSeq)
            ? note
            : cached,
        );
        if (runtime) void client.invalidateQueries({ queryKey, exact: true });
        updateLists();
      }),
  );
  useEffect(() => {
    if (noteId) usePanes.getState().show('editor');
  }, [noteId]);
  useEffect(() => {
    const leave = (event: BeforeUnloadEvent) => {
      if (drafts.hasPending()) {
        event.preventDefault();
        event.returnValue = true;
      }
    };
    window.addEventListener('beforeunload', leave);
    window.addEventListener('online', drafts.retry);
    return () => {
      window.removeEventListener('beforeunload', leave);
      window.removeEventListener('online', drafts.retry);
    };
  }, [drafts]);
  const q = search.trim();
  const sections = useQuery({ queryKey: ['sections'], queryFn: repo.sections });
  const folders = useQuery({ queryKey: ['folders'], queryFn: repo.folders });
  const tags = useQuery({ queryKey: ['tags'], queryFn: repo.tags });
  const smart = useQuery({
    queryKey: ['smart-folders'],
    queryFn: repo.smartFolders,
  });
  const settings = useQuery({ queryKey: ['settings'], queryFn: repo.settings });
  const notes = useQuery({
    queryKey: ['notes', scope, sort],
    enabled: !q,
    queryFn: () =>
      scope.kind === 'smart'
        ? repo.smartNotes(scope.id)
        : repo.notes({ ...filters(scope), sort }),
  });
  const attachmentNotes = useQuery({
    queryKey: ['notes', 'attachment-view'],
    enabled: kind === 'attachments' && !!attachments,
    queryFn: () => repo.notes(),
  });
  const hits = useQuery({
    queryKey: ['search', q, searchPage],
    enabled: !!q,
    queryFn: () => repo.search(q, searchPage * 50),
  });
  const selected = useQuery({
    queryKey: ['note', noteId],
    enabled: !!noteId,
    queryFn: () => repo.note(noteId!),
  });
  const backlinks = useQuery({
    queryKey: ['backlinks', noteId],
    enabled: !!noteId && !!selected.data && !selected.data.deletedAt,
    queryFn: () => repo.backlinks(noteId!),
  });
  const openNote = useCallback(
    (id: string) => {
      navigate(notePath(id));
      usePanes.getState().show('editor');
    },
    [navigate],
  );
  const selectScope = (next: Scope) => {
    setScope(next);
    setSearch('');
    setSearchPage(0);
    setMenu(undefined);
    navigate('/app');
    panes.show('list');
  };
  const structuralChange = () => {
    for (const key of ['sections', 'folders', 'tags', 'smart-folders', 'note'])
      void client.invalidateQueries({ queryKey: [key] });
    updateLists();
  };
  const actions = useMutation({
    mutationFn: (operation: () => Promise<unknown>) => operation(),
    onError: (error) => {
      setActionError(errorText(error));
      if (unauthorized(error)) setExpired(true);
    },
  });
  const run = (operation: () => Promise<unknown>) => {
    setActionError('');
    actions.mutate(operation);
  };
  const [expired, setExpired] = useState(false);
  const needsLogin =
    sync.status === 'auth' ||
    expired ||
    [
      sections.error,
      folders.error,
      tags.error,
      smart.error,
      settings.error,
      notes.error,
      hits.error,
      selected.error,
      backlinks.error,
    ].some(unauthorized);
  const create = useMutation({
    mutationFn: repo.createNote,
    onSuccess: (note) => {
      if (desktop) setFocusNote(note.id);
      client.setQueryData(['note', note.id], note);
      if (
        q ||
        !['all', 'folder', 'unsectioned', 'section', 'pinned'].includes(
          scope.kind,
        )
      ) {
        setSearch('');
        setScope({ kind: 'all' });
      }
      if (scope.kind === 'section' && !note.folderId) setScope({ kind: 'all' });
      updateLists();
      openNote(note.id);
    },
    onError: (error) => {
      setActionError(errorText(error));
      if (unauthorized(error)) setExpired(true);
    },
  });
  const newNote = () => {
    if (create.isPending || (!runtime && needsLogin)) return;
    setActionError('');
    create.mutate({
      id: crypto.randomUUID(),
      body: emptyBody,
      editedAt: new Date().toISOString(),
      folderId:
        scope.kind === 'folder'
          ? scope.id
          : scope.kind === 'section'
            ? folders.data?.find((folder) => folder.sectionId === scope.id)?.id
            : null,
      pinned: scope.kind === 'pinned',
    });
  };
  const newNoteRef = useRef(newNote);
  newNoteRef.current = newNote;
  useEffect(() => {
    const perform = (command: 'sidebar' | 'list' | 'find') => {
      const state = usePanes.getState();
      if (command === 'find') {
        if (!state.list) state.toggle('list');
        state.show('list');
        requestAnimationFrame(() => searchInput.current?.focus());
      } else {
        state.toggle(command);
        state.show(command);
      }
    };
    if (desktop) {
      const bridge = desktop;
      let active = true;
      const consume = () => {
        void bridge
          .takeQuickNote()
          .then((pending) => {
            if (active && pending) newNoteRef.current();
          })
          .catch((error: unknown) => {
            if (active) setActionError(errorText(error));
          });
      };
      const remove = bridge.onCommand((command) => {
        if (command === 'new-note') consume();
        else if (command !== 'preferences') perform(command);
      });
      consume();
      return () => {
        active = false;
        remove();
      };
    }
    const onKey = (event: KeyboardEvent) => {
      if (
        (!event.metaKey && !event.ctrlKey) ||
        event.altKey ||
        event.isComposing ||
        event.repeat
      )
        return;
      if (event.shiftKey && event.code === 'KeyN') {
        event.preventDefault();
        newNoteRef.current();
      }
      if (!event.shiftKey && event.code === 'KeyK') {
        event.preventDefault();
        perform('find');
      }
      if (event.shiftKey && event.code === 'KeyB') {
        event.preventDefault();
        perform('sidebar');
      }
      if (event.shiftKey && event.code === 'KeyL') {
        event.preventDefault();
        perform('list');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  useEffect(() => {
    desktop?.syncStatus(sync.status);
  }, [sync.status]);
  const mutateNote = (note: NoteSummary, operation: () => Promise<unknown>) =>
    run(async () => {
      await drafts.flush(note.id);
      if (drafts.get(note.id).pending)
        throw new Error('Save the pending edit before changing this note.');
      await operation();
      void client.invalidateQueries({ queryKey: ['note', note.id] });
      updateLists();
    });
  const noteActions = (note: NoteSummary) => (
    <NoteActions
      note={note}
      folders={folders.data ?? []}
      disabled={actions.isPending}
      pin={() =>
        mutateNote(note, () =>
          repo.updateNote(note.id, { pinned: !note.pinned }),
        )
      }
      move={(folderId) =>
        mutateNote(note, () => repo.updateNote(note.id, { folderId }))
      }
      remove={() =>
        mutateNote(note, () =>
          note.deletedAt ? repo.restoreNote(note.id) : repo.deleteNote(note.id),
        )
      }
    />
  );
  const rows = q
    ? (hits.data ?? [])
    : [...(notes.data ?? [])].sort(
        (a, b) => Number(b.pinned) - Number(a.pinned) || sorts[sort](a, b),
      );
  const listError = q ? hits.error : notes.error;
  const taxonomyError =
    sections.error ??
    folders.error ??
    tags.error ??
    smart.error ??
    settings.error;
  const activeNote = selected.data;
  const scopeName =
    scope.kind === 'all'
      ? 'All Notes'
      : scope.kind === 'pinned'
        ? 'Pinned'
        : scope.kind === 'trash'
          ? 'Recently Deleted'
          : scope.kind === 'unsectioned'
            ? 'Unsectioned'
            : scope.kind === 'section'
              ? sections.data?.find(({ id }) => id === scope.id)?.name
              : scope.kind === 'folder'
                ? findFolder(folders.data ?? [], scope.id)?.name
                : scope.kind === 'tag'
                  ? tags.data?.find(({ id }) => id === scope.id)?.name
                  : smart.data?.find(({ id }) => id === scope.id)?.name;
  // Search results retain their existing ranking and pagination.
  const pinnedCount = q ? 0 : rows.filter((note) => note.pinned).length;
  const listGroups = pinnedCount
    ? [
        { label: 'Pinned', notes: rows.slice(0, pinnedCount) },
        { label: 'Notes', notes: rows.slice(pinnedCount) },
      ]
    : [{ label: undefined, notes: rows }];

  return (
    <div className="workspace" data-mobile={panes.mobile}>
      <header className="app-bar">
        <strong className="app-brand">
          <img src="/icon-192.png" alt="" width={28} height={28} />
          Notes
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
            aria-label="Note list"
            title="Note list"
            aria-pressed={panes.list}
            onClick={() => panes.toggle('list')}
          >
            <Rows3 aria-hidden="true" />
          </button>
        </div>
        <button
          className="mobile-back"
          onClick={() =>
            panes.show(panes.mobile === 'editor' ? 'list' : 'sidebar')
          }
          hidden={panes.mobile === 'sidebar'}
        >
          {panes.mobile === 'editor' ? 'Back to notes' : 'Back to folders'}
        </button>
        <div className="toolbar-group">
          <button
            className="toolbar-icon"
            aria-label="New note"
            title="New note"
            onClick={newNote}
            disabled={create.isPending || (!runtime && needsLogin)}
          >
            <SquarePen aria-hidden="true" />
          </button>
        </div>
        <div className="editor-toolbar" ref={setToolbarHost} />
        <div className="toolbar-group">
          <ToolbarPopover
            label="More workspace options"
            icon={<Ellipsis aria-hidden="true" />}
          >
            {attachments && (
              <button
                onClick={() => {
                  navigate('/app/attachments');
                  panes.show('editor');
                }}
              >
                Attachments
              </button>
            )}
            <label className="task-setting">
              <input
                type="checkbox"
                checked={settings.data?.data.moveCheckedItems === true}
                disabled={!settings.data || actions.isPending}
                onChange={(event) => {
                  const checked = event.target.checked;
                  run(async () => {
                    client.setQueryData(
                      ['settings'],
                      await repo.updateSettings({
                        ...settings.data?.data,
                        moveCheckedItems: checked,
                      }),
                    );
                  });
                }}
              />{' '}
              Move checked items down
            </label>
            {desktop && <DesktopPreferences />}
            <button
              className="sign-out"
              disabled={actions.isPending}
              onClick={() =>
                run(async () => {
                  if (drafts.hasPending())
                    throw new Error(
                      'Wait for your edits to save before signing out.',
                    );
                  if (
                    runtime &&
                    (await runtime.pendingCount()) &&
                    !window.confirm(
                      'There are unsynced changes on this device. Sign out and keep them for your next sign-in?',
                    )
                  )
                    return;
                  await repo.logout();
                  client.removeQueries({
                    predicate: (query) => query.queryKey[0] !== 'session',
                  });
                  await client.resetQueries({
                    queryKey: ['session'],
                    exact: true,
                  });
                  navigate('/app', { replace: true });
                })
              }
            >
              Sign out
            </button>
          </ToolbarPopover>
        </div>
        <label className="search-pill" data-list-hidden={!panes.list}>
          <Search aria-hidden="true" />
          <input
            ref={searchInput}
            aria-label="Search notes"
            type="search"
            maxLength={500}
            placeholder="Search notes"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setSearchPage(0);
            }}
          />
        </label>
      </header>
      {desktop && <DesktopUpdateBanner drafts={drafts} />}
      {runtime && (
        <div className="sync-bar">
          <span role="status">
            {sync.status === 'auth'
              ? 'Sign-in required'
              : sync.status === 'syncing'
                ? 'Syncing'
                : sync.status === 'offline'
                  ? 'Offline'
                  : sync.status === 'error'
                    ? 'Sync error'
                    : 'Synced'}
            {sync.initial && sync.status === 'syncing'
              ? ` · Downloaded ${sync.rows} items`
              : ''}
            {sync.lastSynced
              ? ` · Last synced ${new Date(sync.lastSynced).toLocaleTimeString()}`
              : ''}
          </span>
          <button
            onClick={() => engine?.retry()}
            disabled={sync.status === 'syncing' || sync.status === 'auth'}
          >
            {sync.status === 'error' ? 'Retry sync' : 'Sync now'}
          </button>
          {sync.message && <span>{sync.message}</span>}
        </div>
      )}
      {storageWarning && (
        <p className="notice" role="alert">
          {storageWarning}
        </p>
      )}
      {needsLogin && (
        <div className="notice">
          <p>
            Sign in again to sync. Your local notes and pending changes are
            kept.
          </p>
          <LoginForm
            onLogin={() => {
              setExpired(false);
              setActionError('');
              void client.invalidateQueries();
              drafts.retry();
              engine?.retry();
            }}
          />
        </div>
      )}
      {actionError && (
        <div role="alert" className="notice">
          {actionError}{' '}
          <button onClick={() => setActionError('')}>Dismiss</button>
        </div>
      )}
      {taxonomyError && (
        <div role="alert" className="notice">
          {errorText(taxonomyError)}
        </div>
      )}
      <div className="panes" data-mobile={panes.mobile}>
        <aside
          className="pane sidebar"
          data-hidden={!panes.sidebar}
          aria-label="Folders and views"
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
        <ResizableNoteList hidden={!panes.list} editorRef={editorPane}>
          <header className="list-tools">
            <div className="list-heading">
              <h1>{q ? 'Search Results' : (scopeName ?? 'Notes')}</h1>
              {(q ? hits.isSuccess : notes.isSuccess) && (
                <p>
                  {rows.length} {rows.length === 1 ? 'note' : 'notes'}
                  {q ? ' on this page' : ''}
                </p>
              )}
            </div>
            <label>
              Sort{' '}
              <select
                value={sort}
                disabled={!!q}
                onChange={(event) => setSort(event.target.value as NoteSort)}
              >
                <option value="edited">Edited</option>
                <option value="created">Created</option>
                <option value="title">Title</option>
              </select>
            </label>
          </header>
          {listError ? (
            <p role="alert">{errorText(listError)}</p>
          ) : (q ? hits.isPending : notes.isPending) ? (
            <p>Loading notes...</p>
          ) : (
            rows.length === 0 && (
              <p>{q ? 'No matching notes.' : 'No notes here.'}</p>
            )
          )}
          {listGroups
            .filter((group) => group.notes.length)
            .map((group) => (
              <div className="note-section" key={group.label ?? 'all'}>
                {group.label && <h2>{group.label}</h2>}
                <ul className="note-rows" aria-label={group.label}>
                  {group.notes.map((note) => (
                    <li
                      key={note.id}
                      aria-current={note.id === noteId}
                      onContextMenu={(event) => {
                        event.preventDefault();
                        setMenu(note.id);
                      }}
                    >
                      <button
                        type="button"
                        className="note-row"
                        onClick={() => openNote(note.id)}
                      >
                        <strong>
                          {note.pinned && <Pin aria-label="Pinned" />}
                          {title(note)}
                        </strong>
                        <span className="note-preview">
                          <time dateTime={note.editedAt}>
                            {new Date(note.editedAt).toLocaleDateString()}
                          </time>
                          <span>
                            {'snippet' in note &&
                            typeof note.snippet === 'string' ? (
                              <Snippet text={note.snippet} />
                            ) : (
                              note.preview || 'No additional text'
                            )}
                          </span>
                        </span>
                      </button>
                      <button
                        aria-label={`Actions for ${title(note)}`}
                        aria-expanded={menu === note.id}
                        onClick={() =>
                          setMenu(menu === note.id ? undefined : note.id)
                        }
                      >
                        <Ellipsis aria-hidden="true" />
                      </button>
                      {menu === note.id && (
                        <div className="row-actions">{noteActions(note)}</div>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          {q && (searchPage > 0 || rows.length === 50) && (
            <div className="inline-form">
              <button
                disabled={searchPage === 0}
                onClick={() => setSearchPage(searchPage - 1)}
              >
                Previous
              </button>
              <button
                disabled={rows.length < 50}
                onClick={() => setSearchPage(searchPage + 1)}
              >
                Next
              </button>
            </div>
          )}
        </ResizableNoteList>
        <main ref={editorPane} className="pane editor-pane" aria-label="Editor">
          {kind === 'attachments' && attachments ? (
            <AttachmentsView
              service={attachments}
              openNote={openNote}
              allowedNoteIds={
                new Set(attachmentNotes.data?.map(({ id }) => id))
              }
            />
          ) : rawId && !noteId ? (
            <p role="alert">Invalid note link.</p>
          ) : selected.isError && !activeNote ? (
            <p role="alert">{errorText(selected.error)}</p>
          ) : !activeNote ? (
            <p className="empty-editor">
              {noteId ? 'Loading note...' : 'Select or create a note.'}
            </p>
          ) : (
            <article key={activeNote.id}>
              <div className="note-tools">
                {noteActions(activeNote)}
                {!activeNote.deletedAt && (
                  <NoteTags
                    note={activeNote}
                    tags={tags.data ?? []}
                    disabled={actions.isPending}
                    change={(id, attached) =>
                      mutateNote(activeNote, () =>
                        repo.tagNote(activeNote.id, id, attached),
                      )
                    }
                    add={(name) =>
                      mutateNote(activeNote, async () => {
                        const tag = await repo.createTag({
                          id: crypto.randomUUID(),
                          name,
                        });
                        void client.invalidateQueries({ queryKey: ['tags'] });
                        await repo.tagNote(activeNote.id, tag.id, true);
                      })
                    }
                  />
                )}
              </div>
              <NoteEditor
                note={activeNote}
                drafts={drafts}
                sortTasks={settings.data?.data.moveCheckedItems === true}
                openNote={openNote}
                attachments={attachments}
                focusOnOpen={focusNote === activeNote.id}
                toolbarHost={toolbarHost}
              />
              <footer className="backlinks">
                <h2>Backlinks</h2>
                {backlinks.isError && (
                  <p role="alert">{errorText(backlinks.error)}</p>
                )}
                {!backlinks.isError && !backlinks.data?.length && (
                  <p>No incoming links.</p>
                )}
                {backlinks.data?.map((link) => (
                  <button key={link.id} onClick={() => openNote(link.id)}>
                    {title(link)}
                  </button>
                ))}
              </footer>
            </article>
          )}
        </main>
      </div>
    </div>
  );
}

function findFolder(folders: Folder[], id: string): Folder | undefined {
  for (const folder of folders) {
    if (folder.id === id) return folder;
    const child = findFolder(folder.children, id);
    if (child) return child;
  }
}

function folderOptions(folders: Folder[], prefix = ''): React.ReactNode[] {
  return folders.flatMap((folder) => [
    <option value={folder.id} key={folder.id}>
      {prefix}
      {folder.name}
    </option>,
    ...folderOptions(folder.children, `${prefix}  /  `),
  ]);
}

function NoteActions({
  note,
  folders,
  disabled,
  pin,
  move,
  remove,
}: {
  note: NoteSummary;
  folders: Folder[];
  disabled: boolean;
  pin: () => void;
  move: (id: string | null) => void;
  remove: () => void;
}) {
  if (note.deletedAt)
    return (
      <button disabled={disabled} onClick={remove}>
        Restore
      </button>
    );
  return (
    <>
      <button disabled={disabled} onClick={pin}>
        {note.pinned ? 'Unpin' : 'Pin'}
      </button>
      <select
        aria-label="Move note to folder"
        disabled={disabled}
        value={note.folderId ?? ''}
        onChange={(event) => move(event.target.value || null)}
      >
        <option value="">No folder</option>
        {folderOptions(folders)}
      </select>
      <button disabled={disabled} onClick={remove}>
        Delete
      </button>
    </>
  );
}

function NoteTags({
  note,
  tags,
  disabled,
  change,
  add,
}: {
  note: NoteSummary;
  tags: Tag[];
  disabled: boolean;
  change: (id: string, attached: boolean) => void;
  add: (name: string) => void;
}) {
  const [text, setText] = useState('');
  const [show, setShow] = useState(false);
  const matching = tags.filter(
    (tag) =>
      !note.tagIds.includes(tag.id) &&
      tag.name.toLowerCase().includes(text.trim().toLowerCase()),
  );
  return (
    <div className="note-tags">
      {tags
        .filter((tag) => note.tagIds.includes(tag.id))
        .map((tag) => (
          <button
            key={tag.id}
            disabled={disabled}
            aria-label={`Remove tag ${tag.name}`}
            onClick={() => change(tag.id, false)}
          >
            #{tag.name} ×
          </button>
        ))}
      <button aria-expanded={show} onClick={() => setShow(!show)}>
        Add tag
      </button>
      {show && (
        <div className="tag-picker">
          <input
            aria-label="Find or create tag"
            value={text}
            maxLength={200}
            onChange={(event) => setText(event.target.value)}
          />
          {matching.slice(0, 10).map((tag) => (
            <button
              disabled={disabled}
              key={tag.id}
              onClick={() => {
                change(tag.id, true);
                setShow(false);
                setText('');
              }}
            >
              #{tag.name}
            </button>
          ))}
          {text.trim() &&
            !tags.some(
              (tag) => tag.name.toLowerCase() === text.trim().toLowerCase(),
            ) && (
              <button
                disabled={disabled}
                onClick={() => {
                  add(text.trim());
                  setShow(false);
                  setText('');
                }}
              >
                Create #{text.trim()}
              </button>
            )}
        </div>
      )}
    </div>
  );
}
