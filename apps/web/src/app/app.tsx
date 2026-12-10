import { id as uuid, type NoteBody } from '@note/shared';
import branding from '../../../desktop/src/branding.json' with { type: 'json' };
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  FolderInput,
  ListPlus,
  Lock,
  LogOut,
  Mail,
  PanelLeft,
  Pin,
  Redo2,
  RefreshCw,
  Rows3,
  Search,
  SlidersHorizontal,
  SquarePen,
  Tag as TagIcon,
  Trash2,
  Undo2,
} from 'lucide-react';
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Navigate,
  Route,
  Routes,
  useNavigate,
  useParams,
} from 'react-router-dom';
import {
  ApiError,
  type Folder,
  type Note,
  type NoteFilters,
  type NoteSummary,
  type Tag,
  type BulkNoteOperation,
  type ListSummary,
} from '../data/repository.js';
import { Drafts, settleDraftsForSignOut } from '../features/editor/drafts.js';
import {
  createVerifier,
  isLockedBody,
  lockBody,
  readVerifier,
  unlockBody,
  unlockKey,
} from '../features/lock/crypto.js';
import { LockedNote } from '../features/lock/locked-note.js';
import {
  LockPasswordDialog,
  type LockPrompt,
} from '../features/lock/password-dialog.js';
import { lockSession } from '../features/lock/session.js';
import { usePanes } from './panes.js';
import { ResizableNoteList } from './resizable-note-list.js';
import { Sidebar, type Scope } from '../features/sidebar/sidebar.js';
import { DownloadToasts } from '../features/downloads/toast.js';
import { lastViewKey, readLastView, writeLastView } from './last-view.js';
import {
  canGo,
  emptyHistory,
  step,
  visit,
  type NoteHistory,
} from '../features/notes/note-history.js';
import { NoteRows, type RowPills } from '../features/notes/note-rows.js';
import {
  applyPositions,
  moveRow,
  sortManually,
  type PositionChange,
} from '../features/notes/manual-order.js';
import { ColumnTabs, ListRows } from '../features/lists/list-rows.js';
import { SettingsDialog } from '../features/settings/settings-dialog.js';
import { NoteMenu, type NoteMenuTarget } from '../features/notes/note-menu.js';
import { MenuItem, MenuSeparator, MoreIcon } from '../shared/menu/menu.js';
import {
  ConfirmDeleteDialog,
  type DeleteRequest,
} from '../features/notes/confirm-delete.js';
import { EditorSkeleton, NoteListSkeleton } from './note-skeleton.js';
import { useSync, type SyncRuntime } from '../data/hooks/use-sync.js';
import { AttachmentsIcon } from '../features/attachments/attachments-icon.js';
import { AttachmentService } from '../features/attachments/service.js';
import {
  DropOverlay,
  dispatchAttachFiles,
  queueFilesForNextNote,
} from '../features/attachments/drop-overlay.js';
import {
  MAX_UPLOAD_BYTES,
  oversizedFilesMessage,
} from '../features/attachments/storage.js';
import type { LocalRepository } from '../data/localRepository.js';
import { desktop } from '../platform/desktop.js';
import { DesktopUpdateBanner } from '../platform/desktop-update.js';
import { ToolbarPopover } from './toolbar.js';
import {
  readSpelling,
  spellChecker,
  type SpellingSettings,
} from '../features/spelling/checker.js';
import { t } from '../shared/i18n/i18n.js';
import { isBlankBody, isBlankList } from '../features/notes/blank.js';
import { DesktopServerField } from '../features/settings/mac-settings.js';
import { copyToClipboard } from '../platform/clipboard.js';
import { LockIcon } from '../features/lock/lock-icon.js';
import { PencilIcon } from '../features/notes/pencil-icon.js';
import {
  markSeen,
  readSeen,
  startupAction,
  usedBefore,
} from '../features/whats-new/releases.js';
import { useRepository } from '../data/hooks/use-repository.js';
import { useDarkSystemBars } from '../platform/hooks/use-dark-system-bars.js';
import { useEditorHistory } from '../features/editor/hooks/use-editor-history.js';
import { useEditorUndo } from '../features/editor/hooks/use-editor-undo.js';

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : t('Something went wrong.');
const unauthorized = (error: unknown) =>
  error instanceof ApiError && error.status === 401;
const isPhoneLayout = () => !!window.matchMedia?.('(max-width: 760px)').matches;
const notePath = (id: string) => `/app/note/${id}`;
type NewNote = Parameters<ReturnType<typeof useRepository>['createNote']>[0];
const emptyBody: NoteBody = {
  type: 'doc',
  content: [{ type: 'paragraph' }],
};
let editorModule:
  Promise<typeof import('../features/editor/note-editor.js')> | undefined;
/**
 * Starts loading the editor without waiting for a note to open, so its chunks
 * download and parse while the shell opens IndexedDB and renders the list.
 */
export const preloadEditor = () =>
  (editorModule ??= import('../features/editor/note-editor.js'));
const NoteEditor = lazy(() =>
  preloadEditor().then(({ NoteEditor }) => ({ default: NoteEditor })),
);
const ListView = lazy(() =>
  import('../features/lists/list-view.js').then(({ ListView }) => ({
    default: ListView,
  })),
);
const columnTabKey = 'notex:column-tab';
/** Where the notes column was when a note or list opened; see note-history.ts. */
type HistoryColumn = { scope: Scope; tab: 'notes' | 'lists' };
const scopeId = (scope: Scope) => ('id' in scope ? scope.id : undefined);
const sameScope = (a: Scope, b: Scope) =>
  a.kind === b.kind && scopeId(a) === scopeId(b);
// The release notes and their window load only when shown or checked.
const loadWhatsNew = () => import('../features/whats-new/whats-new.js');
const WhatsNewDialog = lazy(() =>
  loadWhatsNew().then(({ WhatsNewDialog }) => ({ default: WhatsNewDialog })),
);
const AttachmentsView = lazy(() =>
  import('../features/attachments/view.js').then(({ AttachmentsView }) => ({
    default: AttachmentsView,
  })),
);

export function WorkspaceSkeleton() {
  return (
    <div className="workspace" aria-busy="true" aria-label={t('Loading notes')}>
      <aside className="pane note-list">
        <NoteListSkeleton />
      </aside>
      <main className="pane editor-pane">
        <EditorSkeleton />
      </main>
    </div>
  );
}

function readNoteLocks(key: string): Set<string> {
  const raw = localStorage.getItem(key);
  if (!raw) return new Set();
  const ids: unknown = JSON.parse(raw);
  if (!Array.isArray(ids) || !ids.every((id) => typeof id === 'string'))
    throw new Error('Invalid note lock preferences.');
  return new Set(ids);
}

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
      <LoginForm
        full
        onLogin={(user) => client.setQueryData(['session'], user)}
      />
    );
  if (!session.data && session.isError)
    return (
      <main className="login">
        <p role="alert">{errorText(session.error)}</p>
        <button onClick={() => void session.refetch()}>{t('Retry')}</button>
      </main>
    );
  if (!session.data) return <WorkspaceSkeleton />;
  return (
    <>
      <DownloadToasts />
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
              <Workspace key={session.data.id} account={session.data.id} />
            )
          }
        />
        <Route path="*" element={<Navigate to="/app" replace />} />
      </Routes>
    </>
  );
}

function LoginForm({
  onLogin,
  full = false,
}: {
  onLogin: (
    user: Awaited<ReturnType<ReturnType<typeof useRepository>['me']>>,
  ) => void;
  /** The sign-in screen; otherwise a compact form inside the workspace. */
  full?: boolean;
}) {
  const repo = useRepository();
  useDarkSystemBars(full);
  const login = useMutation({
    mutationFn: (input: Parameters<typeof repo.login>[0]) => repo.login(input),
    onSuccess: onLogin,
  });
  return (
    <main className={full ? 'login login-screen' : 'login'}>
      {full && desktop && <DesktopUpdateBanner />}
      <form
        className={full ? 'login-card' : undefined}
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          login.mutate({
            email: String(data.get('email')),
            password: String(data.get('password')),
          });
        }}
      >
        {full ? (
          <>
            <h1 className="login-brand">
              <img
                className="login-logo"
                src="/icon-192.png"
                alt=""
                width={56}
                height={56}
              />
              {branding.APP_NAME}
            </h1>
            <p className="login-lede">{t('Sign in to your notes')}</p>
          </>
        ) : null}
        <label className="login-field">
          {full && <Mail aria-hidden="true" />}
          <span className={full ? 'sr-only' : undefined}>
            {t('Email')}
          </span>{' '}
          <input
            required
            name="email"
            type="email"
            autoComplete="username"
            placeholder={full ? t('Email address') : undefined}
          />
        </label>
        <label className="login-field">
          {full && <Lock aria-hidden="true" />}
          <span className={full ? 'sr-only' : undefined}>
            {t('Password')}
          </span>{' '}
          <input
            required
            name="password"
            type="password"
            autoComplete="current-password"
            placeholder={full ? t('Password') : undefined}
          />
        </label>
        <button className="login-submit" disabled={login.isPending}>
          {login.isPending && full ? t('Signing in…') : t('Sign in')}
        </button>
        {login.isError && (
          <p className="login-error" role="alert">
            {errorText(login.error)}
          </p>
        )}
      </form>
      {full && desktop && <DesktopServerField />}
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
            recoveryPrefix: `notex:recover:${db.name}:`,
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
                throw new ApiError(
                  401,
                  t('Sign in again to upload attachments.'),
                );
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
        {failure ? <p role="alert">{failure}</p> : t('Opening local notes...')}
      </main>
    );
  return <Workspace {...binding} account={account} />;
}

function Workspace({
  account,
  runtime,
  uploads,
  attachments,
}: {
  account: string;
  runtime?: SyncRuntime;
  uploads?: (signal: AbortSignal) => Promise<void>;
  attachments?: AttachmentService;
}) {
  const { noteId: rawId, kind } = useParams();
  const noteId = kind === 'note' ? uuid.safeParse(rawId).data : undefined;
  const listId = kind === 'list' ? uuid.safeParse(rawId).data : undefined;
  const navigate = useNavigate();
  const repo = useRepository();
  const client = useQueryClient();
  const panes = usePanes();
  const viewKey = lastViewKey(account);
  // Startup goes back to the note this device last showed, in its view.
  const [restored] = useState(() => readLastView(viewKey));
  // Saves where this device is now; set once the view is known (below).
  const saveView = useRef(() => {});
  const [scope, setScope] = useState<Scope>(
    () => restored?.scope ?? { kind: 'all' },
  );
  const [search, setSearch] = useState('');
  const [searchPage, setSearchPage] = useState(0);
  const [menu, setMenu] = useState<NoteMenuTarget>();
  const closeMenu = useCallback(() => setMenu(undefined), []);
  const lockKey = `notex-note-edit-locks:${account}`;
  const [lockedNotes, setLockedNotes] = useState<ReadonlySet<string>>(() => {
    try {
      return readNoteLocks(lockKey);
    } catch (error) {
      console.error('Could not load note lock preferences', error);
      return new Set();
    }
  });
  const [actionError, setActionError] = useState('');
  useEffect(() => {
    const update = (event: StorageEvent) => {
      if (event.key !== lockKey && event.key !== null) return;
      try {
        setLockedNotes(readNoteLocks(lockKey));
      } catch (error) {
        setActionError(errorText(error));
      }
    };
    window.addEventListener('storage', update);
    return () => window.removeEventListener('storage', update);
  }, [lockKey]);
  const [focusNote, setFocusNote] = useState<string>();
  const [provisional, setProvisional] = useState<{
    input: NewNote;
    note: Note;
    scope: Scope;
    failed?: boolean;
  }>();
  const searchInput = useRef<HTMLInputElement>(null);
  const editorPane = useRef<HTMLElement>(null);
  const scrollPositions = useRef(new Map<string, number>());
  const updateLists = useCallback(() => {
    for (const key of ['notes', 'search', 'link-picker', 'backlinks'])
      void client.invalidateQueries({ queryKey: [key] });
  }, [client]);
  const [noteSaved] = useState(() => (note: Note) => {
    const queryKey = ['note', note.id];
    // A liveQuery-triggered read may have captured the pre-save body.
    void client.cancelQueries({ queryKey, exact: true });
    client.setQueryData<Note>(queryKey, (cached) =>
      !cached || BigInt(note.serverSeq) >= BigInt(cached.serverSeq)
        ? note
        : cached,
    );
    if (runtime) {
      client.setQueryData(['note-pending', note.id], true);
      void client.invalidateQueries({ queryKey, exact: true });
    }
    updateLists();
  });
  const [drafts] = useState(
    () =>
      new Drafts(
        repo,
        noteSaved,
        (at) =>
          window.dispatchEvent(new CustomEvent('notex-edit', { detail: at })),
        runtime?.recoveryPrefix,
      ),
  );
  const {
    engine,
    state: sync,
    storageWarning,
  } = useSync(runtime, uploads, drafts.flushAll);
  const flush = useCallback(async () => {
    await drafts.flushAll();
    void engine?.flush();
  }, [drafts, engine]);
  useEffect(() => {
    if (noteId) usePanes.getState().show('editor');
  }, [noteId]);
  useEffect(() => {
    const leave = (event: BeforeUnloadEvent) => {
      if (drafts.hasPending()) {
        const protectedDrafts = drafts.checkpoint();
        void flush();
        if (!protectedDrafts) {
          event.preventDefault();
          event.returnValue = true;
        }
      }
    };
    const flushNow = () => void flush();
    const exiting = () => {
      saveView.current();
      drafts.checkpoint();
      flushNow();
    };
    const hidden = () => {
      if (document.visibilityState === 'hidden') exiting();
    };
    window.addEventListener('beforeunload', leave);
    window.addEventListener('online', flushNow);
    window.addEventListener('blur', flushNow);
    window.addEventListener('pagehide', exiting);
    document.addEventListener('visibilitychange', hidden);
    const removeQuit = desktop?.onBeforeQuit?.(() => {
      saveView.current();
      drafts.checkpoint();
      return flush();
    });
    drafts.retry();
    return () => {
      window.removeEventListener('beforeunload', leave);
      window.removeEventListener('online', flushNow);
      window.removeEventListener('blur', flushNow);
      window.removeEventListener('pagehide', exiting);
      document.removeEventListener('visibilitychange', hidden);
      removeQuit?.();
    };
  }, [drafts, flush]);
  useEffect(() => {
    if (noteId)
      return () => {
        void flush();
      };
  }, [flush, noteId]);
  const q = search.trim();
  // A folder's column shows its notes or its lists (Notes | Lists).
  const [columnTab, setColumnTab] = useState<'notes' | 'lists'>(() =>
    localStorage.getItem(columnTabKey) === 'lists' ? 'lists' : 'notes',
  );
  const changeColumnTab = (tab: 'notes' | 'lists') => {
    setColumnTab(tab);
    localStorage.setItem(columnTabKey, tab);
    if (tab === columnTab || scope.kind !== 'folder') return;
    // Lists opens the most recent list (a new one if there are none), so
    // the note from Notes doesn't stay on screen. Phones stay on the rows.
    if (tab === 'lists') {
      if (!repo.lists) return;
      const folderId = scope.id;
      void client
        .fetchQuery({
          queryKey: ['lists', folderId],
          queryFn: () => repo.lists!(folderId),
        })
        .then(
          (lists) => {
            if (!listsModeRef.current) return;
            if (!lists.length) newList();
            else if (!isPhoneLayout()) openList(lists[0]!.id);
          },
          (error: unknown) => setActionError(errorText(error)),
        );
    } else if (kind === 'list' && !isPhoneLayout()) {
      const first = rowsRef.current[0];
      if (first) openNote(first.id);
      else navigate('/app');
    }
  };
  const listsTab = !q && scope.kind === 'folder' && !!repo.lists;
  const listsMode = listsTab && columnTab === 'lists';
  const listsModeRef = useRef(listsMode);
  listsModeRef.current = listsMode;
  const [newListId, setNewListId] = useState<string>();
  /** New notes and lists made on this device, not yet given any content. */
  const fresh = useRef(new Set<string>());
  const sections = useQuery({ queryKey: ['sections'], queryFn: repo.sections });
  const folders = useQuery({ queryKey: ['folders'], queryFn: repo.folders });
  const tags = useQuery({ queryKey: ['tags'], queryFn: repo.tags });
  const smart = useQuery({
    queryKey: ['smart-folders'],
    queryFn: repo.smartFolders,
  });
  const settings = useQuery({ queryKey: ['settings'], queryFn: repo.settings });
  const spelling = readSpelling(settings.data?.data);
  const spellingKey = JSON.stringify(spelling);
  useEffect(() => {
    spellChecker().configure(JSON.parse(spellingKey) as SpellingSettings);
  }, [spellingKey]);
  // 'import': only the Import section, from the Mac app's File menu.
  const [settingsOpen, setSettingsOpen] = useState<boolean | 'import'>(false);
  const [whatsNewOpen, setWhatsNewOpen] = useState(false);
  // Read before this device remembers a view: a fresh install has none.
  const [firstRun] = useState(() => readSeen() === null && !usedBefore());
  useEffect(() => {
    if (import.meta.env.MODE === 'test') return;
    // After startup settles: the first launch after a release shows its notes.
    const timer = window.setTimeout(() => {
      void loadWhatsNew()
        .then(({ latestVersion }) => {
          const action = startupAction(latestVersion, readSeen(), firstRun);
          if (action === 'show') setWhatsNewOpen(true);
          else if (action === 'mark' && latestVersion) markSeen(latestVersion);
        })
        .catch(() => undefined);
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [firstRun]);
  // Undo and Redo in the workspace menu, for phones without a keyboard.
  const [workspaceMenuOpen, setWorkspaceMenuOpen] = useState(false);
  const history = useEditorHistory(
    workspaceMenuOpen && panes.mobile === 'editor',
  );
  // The Undo button left of the "..." on the phone editor screen.
  const phoneUndo = useEditorUndo(
    panes.mobile === 'editor' && isPhoneLayout() && kind === 'note',
  );
  const notes = useQuery({
    queryKey: ['notes', scope],
    enabled: !q,
    queryFn: () =>
      scope.kind === 'smart'
        ? repo.smartNotes(scope.id)
        : repo.notes({ ...filters(scope), sort: 'edited' }),
  });
  const listRows = useQuery({
    queryKey: ['lists', scope.kind === 'folder' ? scope.id : null],
    enabled: listsMode,
    queryFn: () => repo.lists!(scope.kind === 'folder' ? scope.id : null),
  });
  const deletedLists = useQuery({
    queryKey: ['lists', 'deleted'],
    enabled: !q && scope.kind === 'trash' && !!repo.deletedLists,
    queryFn: () => repo.deletedLists!(),
  });
  const openList = useCallback(
    (id: string) => {
      openFirstIn.current = undefined;
      setMenu(undefined);
      navigate(`/app/list/${id}`);
      usePanes.getState().show('editor');
    },
    [navigate],
  );
  const listChanged = () => {
    void client.invalidateQueries({ queryKey: ['lists'] });
    void client.invalidateQueries({ queryKey: ['list'] });
  };
  const newList = () => {
    if (scope.kind !== 'folder' || !repo.createList) return;
    setActionError('');
    const id = crypto.randomUUID();
    const folderId = scope.id;
    fresh.current.add(id);
    void repo.createList({ id, folderId, title: '' }).then(
      () => {
        listChanged();
        setNewListId(id);
        openList(id);
      },
      (error: unknown) => setActionError(errorText(error)),
    );
  };
  const attachmentNotes = useQuery({
    queryKey: ['notes', 'attachment-view'],
    enabled: kind === 'attachments' && !!attachments,
    queryFn: () => repo.notes(),
  });
  const attachmentTitles = useMemo(
    () =>
      new Map(
        attachmentNotes.data?.map(({ id, title }) => [id, title] as const),
      ),
    [attachmentNotes.data],
  );
  // Opening a note from Attachments moves the notes column to that note's
  // folder (All Notes when it has none), so its card shows highlighted.
  const openAttachmentNote = (id: string) => {
    const listed = attachmentNotes.data?.find((note) => note.id === id);
    void (listed ? Promise.resolve(listed) : repo.note(id)).then(
      (note) => {
        setSearch('');
        setSearchPage(0);
        setColumnTab('notes');
        setScope(
          note.folderId
            ? { kind: 'folder', id: note.folderId }
            : { kind: 'all' },
        );
        setReveal(id);
        openNote(id);
      },
      () => openNote(id),
    );
  };
  const attachmentNoteBody = useCallback(
    async (id: string) => (await repo.note(id)).body,
    [repo],
  );
  const hits = useQuery({
    queryKey: ['search', q, searchPage],
    enabled: !!q,
    queryFn: () => repo.search(q, searchPage * 50),
  });
  const selected = useQuery({
    queryKey: ['note', noteId],
    enabled: !!noteId && noteId !== provisional?.note.id,
    queryFn: () => repo.note(noteId!),
  });
  const backlinks = useQuery({
    queryKey: ['backlinks', noteId],
    enabled: !!noteId && !!selected.data && !selected.data.deletedAt,
    queryFn: () => repo.backlinks(noteId!),
  });
  const pendingNote = useQuery({
    queryKey: ['note-pending', noteId],
    enabled: !!noteId && !!runtime,
    queryFn: () => runtime!.pendingNote(noteId!),
  });
  // A restored folder, tag, section or smart folder may be gone by now.
  const scopeExists =
    scope.kind === 'folder'
      ? folders.data && !!findFolder(folders.data, scope.id)
      : scope.kind === 'section'
        ? sections.data?.some(({ id }) => id === scope.id)
        : scope.kind === 'tag'
          ? tags.data?.some(({ id }) => id === scope.id)
          : scope.kind === 'smart'
            ? smart.data?.some(({ id }) => id === scope.id)
            : true;
  useEffect(() => {
    if (scopeExists === false) setScope({ kind: 'all' });
  }, [scopeExists]);
  const lastNote = useRef(restored?.noteId);
  if (noteId) lastNote.current = noteId;
  // Remember every note shown, and its view, as it is shown; leaving the
  // app (hidden, closed, quit) saves it again.
  saveView.current = () => {
    if (scopeExists)
      writeLastView(viewKey, { scope, noteId: lastNote.current });
  };
  useEffect(() => {
    if (scopeExists)
      writeLastView(viewKey, { scope, noteId: lastNote.current });
  }, [viewKey, scope, noteId, scopeExists]);
  // The view whose first note should open once its list loads: "startup", a
  // scope picked in the sidebar, or nothing.
  const openFirstIn = useRef<Scope | 'startup' | undefined>('startup');
  // The note open before Attachments, for its Back button.
  const attachmentsReturn = useRef<
    { path: string; pane: typeof panes.mobile } | undefined
  >(undefined);
  // A note to scroll to in the notes column (opened from Attachments).
  const [reveal, setReveal] = useState<string>();
  useEffect(() => {
    if (reveal && noteId && noteId !== reveal) setReveal(undefined);
  }, [noteId, reveal]);
  const openNote = useCallback(
    (id: string) => {
      openFirstIn.current = undefined;
      setMenu(undefined);
      navigate(notePath(id));
      usePanes.getState().show('editor');
    },
    [navigate],
  );
  // Back and Forward between the notes and lists shown in this window, with
  // the app bar arrows, Cmd+[ / Cmd+] and a mouse's side buttons; see
  // note-history.ts. Each step also puts the notes column back as it was
  // (folder, Notes | Lists), so the item shows selected there. One deleted
  // since is skipped.
  const [noteHistory, setNoteHistory] =
    useState<NoteHistory<HistoryColumn>>(emptyHistory);
  const noteHistoryRef = useRef(noteHistory);
  noteHistoryRef.current = noteHistory;
  const columnRef = useRef<HistoryColumn>({ scope, tab: columnTab });
  columnRef.current = { scope, tab: columnTab };
  useEffect(() => {
    const id = noteId ?? listId;
    if (!id) return;
    const entry = {
      kind: noteId ? 'note' : 'list',
      id,
      column: columnRef.current,
    } as const;
    setNoteHistory((current) => visit(current, entry));
  }, [noteId, listId]);
  const travel = useCallback(
    (by: -1 | 1) => {
      void step(noteHistoryRef.current, by, ({ kind, id }) =>
        (kind === 'note'
          ? repo.note(id)
          : (repo.list?.(id).then(({ list }) => list) ??
            Promise.reject(new Error('No lists')))
        ).then(
          (item) => !item.deletedAt,
          () => false,
        ),
      ).then((next) => {
        if (!next) return;
        const { kind, id, column } = next.entry;
        setNoteHistory(next.history);
        setSearch('');
        setSearchPage(0);
        setScope((current) =>
          sameScope(current, column.scope) ? current : column.scope,
        );
        setColumnTab(column.tab);
        localStorage.setItem(columnTabKey, column.tab);
        if (kind === 'note') {
          setReveal(id);
          openNote(id);
        } else openList(id);
      });
    },
    [repo, openNote, openList],
  );
  const travelRef = useRef(travel);
  travelRef.current = travel;
  useEffect(() => {
    const keys: Record<string, -1 | 1> = {
      '[': -1,
      ']': 1,
      BracketLeft: -1,
      BracketRight: 1,
    };
    const buttons: Record<number, -1 | 1> = { 3: -1, 4: 1 };
    const onKey = (event: KeyboardEvent) => {
      if (
        (!event.metaKey && !event.ctrlKey) ||
        event.altKey ||
        event.shiftKey ||
        event.isComposing
      )
        return;
      const by = keys[event.key] ?? keys[event.code];
      if (!by) return;
      event.preventDefault();
      travelRef.current(by);
    };
    const onMouse = (event: MouseEvent) => {
      const by = buttons[event.button];
      if (!by) return;
      event.preventDefault();
      travelRef.current(by);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('mouseup', onMouse);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mouseup', onMouse);
    };
  }, []);
  const selectScope = (next: Scope) => {
    setScope(next);
    setSearch('');
    setSearchPage(0);
    setMenu(undefined);
    navigate('/app');
    panes.show('list');
    openFirstIn.current = next;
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
  // Spelling preferences sync through user settings to every device.
  const saveSpelling = (next: SpellingSettings) => {
    spellChecker().configure(next);
    run(async () => {
      const latest = await repo.settings();
      client.setQueryData(
        ['settings'],
        await repo.updateSettings({ ...latest.data, spelling: next }),
      );
    });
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
    ].some(unauthorized);
  const create = useMutation({
    mutationFn: ({ input }: { input: NewNote; optimisticScope?: Scope }) =>
      repo.createNote(input),
    onSuccess: (note, { optimisticScope }) => {
      if (optimisticScope) {
        client.setQueryData(['note', note.id], note);
        client.setQueryData<NoteSummary[]>(
          ['notes', optimisticScope],
          (rows) =>
            rows?.some((row) => row.id === note.id)
              ? rows
              : [note, ...(rows ?? [])],
        );
        setProvisional((current) =>
          current?.note.id === note.id ? undefined : current,
        );
        updateLists();
        return;
      }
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
    onError: (error, { input: { id } }) => {
      setProvisional((current) =>
        current?.note.id === id ? { ...current, failed: true } : current,
      );
      setActionError(errorText(error));
      if (unauthorized(error)) setExpired(true);
    },
  });
  const persistNewNote = (input: NewNote, optimisticScope: Scope) => {
    const pending = create.mutateAsync({ input, optimisticScope });
    drafts.trackCreation(input.id, pending);
  };
  const newNote = () => {
    if (listsModeRef.current) return newList();
    if (create.isPending || provisional || (!runtime && needsLogin)) return;
    setActionError('');
    const input = {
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
    };
    fresh.current.add(input.id);
    if (!runtime) {
      create.mutate({ input });
      return;
    }
    const nextScope =
      q ||
      !['all', 'folder', 'unsectioned', 'section', 'pinned'].includes(
        scope.kind,
      ) ||
      (scope.kind === 'section' && !input.folderId)
        ? { kind: 'all' as const }
        : scope;
    const note: Note = {
      ...input,
      folderId: input.folderId ?? null,
      bodyHash: '',
      title: '',
      preview: '',
      bodyText: '',
      createdAt: input.editedAt,
      updatedAt: input.editedAt,
      deletedAt: null,
      tagIds: [],
      serverSeq: '0',
      version: 0,
    };
    setSearch('');
    setScope(nextScope);
    setFocusNote(note.id);
    setProvisional({ input, note, scope: nextScope });
    openNote(note.id);
    persistNewNote(input, nextScope);
  };
  const newNoteRef = useRef(newNote);
  newNoteRef.current = newNote;
  const openAttachments = () => {
    openFirstIn.current = undefined;
    attachmentsReturn.current = {
      path: noteId ? notePath(noteId) : listId ? `/app/list/${listId}` : '/app',
      pane: panes.mobile,
    };
    navigate('/app/attachments');
    panes.show('editor');
  };
  // Back from Attachments (its back button, or the Attachments icon again)
  // returns to the note, list or column shown before it opened.
  const closeAttachments = () => {
    const previous = attachmentsReturn.current;
    navigate(previous?.path ?? '/app');
    panes.show(previous?.pane ?? 'list');
  };
  // A note or list made here and left without anything in it is not kept:
  // once it is no longer on screen it is deleted for good (Recently Deleted
  // stays clean too). Only ones this device made in this session qualify,
  // and each is read again from local storage, after its edits are saved,
  // so nothing with content is ever removed.
  const shownId = noteId ?? listId;
  const shownRef = useRef(shownId);
  shownRef.current = shownId;
  useEffect(() => {
    if (!shownId || !fresh.current.has(shownId)) return;
    const id = shownId;
    const isList = kind === 'list';
    return () => {
      void (async () => {
        // Let a field being left (a list's name) save first.
        await new Promise((resolve) => setTimeout(resolve, 500));
        if (shownRef.current === id || !fresh.current.has(id)) return;
        if (isList) {
          const { list, items } = await repo.list!(id);
          if (list.deletedAt || !isBlankList(list.title, items.length)) {
            fresh.current.delete(id);
            return;
          }
          if (shownRef.current === id) return;
          fresh.current.delete(id);
          await repo.deleteList!(id);
          await repo.purgeList!(id);
          listChanged();
          return;
        }
        await drafts.flushAll();
        if (shownRef.current === id || drafts.get(id).pending) return;
        const note = await repo.note(id);
        if (note.deletedAt || !isBlankBody(note.body)) {
          fresh.current.delete(id);
          return;
        }
        if (shownRef.current === id) return;
        fresh.current.delete(id);
        await repo.deleteNote(id);
        await repo.purgeNote(id);
        client.removeQueries({ queryKey: ['note', id], exact: true });
        updateLists();
      })().catch((error: unknown) =>
        console.error('Could not remove an empty note or list', error),
      );
    };
    // Runs when the shown note or list changes, not on every render.
  }, [shownId]);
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
        else if (command === 'preferences') setSettingsOpen(true);
        else if (command === 'whats-new') setWhatsNewOpen(true);
        else if (command === 'import') setSettingsOpen('import');
        else perform(command);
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
        throw new Error(t('Save the pending edit before changing this note.'));
      await operation();
      void client.invalidateQueries({ queryKey: ['note', note.id] });
      updateLists();
    });
  const noteIdRef = useRef(noteId);
  noteIdRef.current = noteId;
  const [deleteRequest, setDeleteRequest] = useState<DeleteRequest>();
  // Multi-selection in the note list: Cmd-click, Shift-click, Cmd+A, or a
  // long-press on a phone.
  const [picked, setPicked] = useState<ReadonlySet<string>>(() => new Set());
  const pickAnchor = useRef<string | undefined>(undefined);
  const pick = useCallback((id: string, mode: 'toggle' | 'range') => {
    const list = rowsRef.current;
    setPicked((current) => {
      const next = new Set(current);
      // Starting a selection keeps the open note in it, like Finder.
      const open = noteIdRef.current;
      if (!next.size && open && open !== id && !isPhoneLayout()) next.add(open);
      if (mode === 'range') {
        const anchor = pickAnchor.current ?? open;
        const from = list.findIndex((note) => note.id === anchor);
        const to = list.findIndex((note) => note.id === id);
        if (from >= 0 && to >= 0) {
          for (const note of list.slice(
            Math.min(from, to),
            Math.max(from, to) + 1,
          ))
            next.add(note.id);
          return next;
        }
      }
      if (!next.delete(id)) next.add(id);
      pickAnchor.current = id;
      return next;
    });
  }, []);
  const clearPicked = useCallback(() => {
    pickAnchor.current = undefined;
    setPicked((current) => (current.size ? new Set() : current));
  }, []);
  // Saved together where the store allows: one local transaction.
  const bulkNotes = async (operations: BulkNoteOperation[]) => {
    if (repo.bulkNotes) await repo.bulkNotes(operations);
    else
      for (const operation of operations) {
        if (operation.action === 'move')
          await repo.updateNote(operation.id, { folderId: operation.folderId });
        else if (operation.action === 'pin')
          await repo.updateNote(operation.id, { pinned: operation.pinned });
        else if (operation.action === 'position')
          await repo.updateNote(operation.id, {
            position: operation.position,
          });
        else if (operation.action === 'delete')
          await repo.deleteNote(operation.id);
        else if (operation.action === 'restore')
          await repo.restoreNote(operation.id);
        else await repo.purgeNote(operation.id);
      }
    for (const { id } of operations)
      void client.invalidateQueries({ queryKey: ['note', id], exact: true });
    updateLists();
  };
  // Every delete path asks first (menus, right-click, keyboard).
  const requestDelete = (targets: NoteSummary[], permanent = false) => {
    if (!targets.length) return;
    // Deleting a locked note asks for the lock password, even when it is
    // open: one ask covers the whole batch.
    const locked = targets.filter(
      (note) =>
        note.locked === true ||
        (activeNoteRef.current?.id === note.id &&
          isLockedBody(activeNoteRef.current.body)),
    ).length;
    const verifier = lockVerifier;
    // For good: from Recently Deleted, or straight away (Delete Immediately),
    // which moves the notes there first and purges them in the same save, so
    // the server and other devices drop them and their attachments as when
    // Recently Deleted is emptied.
    const purge = (alreadyDeleted: boolean) => {
      setPicked(new Set());
      const removed = new Set(targets.map(({ id }) => id));
      run(async () => {
        if (!alreadyDeleted)
          for (const { id } of targets) await drafts.flush(id);
        await bulkNotes(
          targets.flatMap(({ id }) => [
            ...(alreadyDeleted ? [] : [{ id, action: 'delete' as const }]),
            { id, action: 'purge' as const },
          ]),
        );
        if (noteIdRef.current && removed.has(noteIdRef.current))
          navigate('/app', { replace: true });
      });
    };
    setDeleteRequest({
      titles: targets.map((note) => note.title),
      permanent,
      locked,
      verify: async (password) =>
        !!verifier && !!(await unlockKey(verifier, password)),
      confirmPermanent: () => purge(false),
      confirm: () => {
        if (permanent) return purge(true);
        setPicked(new Set());
        if (targets.length > 1) {
          const removed = new Set(targets.map(({ id }) => id));
          run(async () => {
            await bulkNotes(
              targets.map(({ id }) => ({ id, action: 'delete' as const })),
            );
            if (noteIdRef.current && removed.has(noteIdRef.current))
              navigate('/app', { replace: true });
          });
          return;
        }
        // The list as it was: the next note down, or else the one above.
        const list = rowsRef.current;
        const removed = new Set(targets.map(({ id }) => id));
        for (const note of targets)
          mutateNote(note, async () => {
            await repo.deleteNote(note.id);
            // Cached lists must not offer it as a view's first note.
            client.setQueriesData<NoteSummary[]>(
              {
                queryKey: ['notes'],
                predicate: ({ queryKey }) =>
                  (queryKey[1] as Partial<Scope> | undefined)?.kind !== 'trash',
              },
              (cached) => cached?.filter(({ id }) => id !== note.id),
            );
            if (noteIdRef.current !== note.id) return;
            const index = list.findIndex(({ id }) => id === note.id);
            const left = ({ id }: NoteSummary) => !removed.has(id);
            const next =
              index < 0
                ? undefined
                : (list.slice(index + 1).find(left) ??
                  list.slice(0, index).reverse().find(left));
            if (next && !isPhoneLayout())
              navigate(notePath(next.id), { replace: true });
            else {
              navigate('/app', { replace: true });
              usePanes.getState().show('list');
            }
          });
      },
    });
  };
  const requestDeleteRef = useRef(requestDelete);
  requestDeleteRef.current = requestDelete;
  const toggleNoteLock = (id: string) => {
    setActionError('');
    try {
      const next = readNoteLocks(lockKey);
      if (!next.delete(id)) next.add(id);
      localStorage.setItem(lockKey, JSON.stringify([...next]));
      // The menu stays open so the switch can be seen to flip.
      setLockedNotes(next);
      if (next.has(id)) void drafts.flush(id);
    } catch (error) {
      setActionError(
        t('Could not change read only: {error}', { error: errorText(error) }),
      );
    }
  };
  // Locked notes (lock/): one password, asked for in a dialog.
  const [lockPrompt, setLockPrompt] = useState<LockPrompt>();
  const activeNoteRef = useRef<Note | undefined>(undefined);
  const askLockKey = (
    prompt: Omit<LockPrompt, 'submit' | 'cancel'>,
    submit: (password: string, hint: string) => Promise<CryptoKey | string>,
  ) =>
    new Promise<CryptoKey | undefined>((resolve) => {
      closeMenu();
      setLockPrompt({
        ...prompt,
        cancel: () => {
          setLockPrompt(undefined);
          resolve(undefined);
        },
        submit: async (password, hint) => {
          const result = await submit(password, hint);
          if (typeof result === 'string') return result;
          setLockPrompt(undefined);
          resolve(result);
        },
      });
    });
  const lockVerifier = readVerifier(settings.data?.data.noteLock);
  const enterLockPassword = (title: string) => {
    const verifier = lockVerifier;
    if (!verifier) return Promise.resolve(undefined);
    return askLockKey(
      { mode: 'enter', title, hint: verifier.hint },
      async (password) =>
        (await unlockKey(verifier, password)) ??
        t('Wrong password. Try again.'),
    );
  };
  const lockNote = async (id: string) => {
    await drafts.flush(id);
    const note = await repo.note(id);
    if (isLockedBody(note.body)) return;
    const attachments = JSON.stringify(note.body).includes(
      '"type":"attachment"',
    );
    const title = t('Lock "{title}"', {
      title: note.title || t('Untitled note'),
    });
    let key = lockSession.key();
    if (!lockVerifier)
      key = await askLockKey(
        { mode: 'create', title: t('Create a lock password'), attachments },
        async (password, hint) => {
          const latest = await repo.settings();
          if (readVerifier(latest.data.noteLock))
            return 'A lock password was just set on another device. Close this and lock the note again.';
          const created = await createVerifier(password, hint);
          client.setQueryData(
            ['settings'],
            await repo.updateSettings({
              ...latest.data,
              noteLock: created.verifier,
            }),
          );
          return created.key;
        },
      );
    else if (!key) {
      const verifier = lockVerifier;
      key = await askLockKey(
        { mode: 'enter', title, hint: verifier.hint, attachments },
        async (password) =>
          (await unlockKey(verifier, password)) ??
          t('Wrong password. Try again.'),
      );
    } else if (attachments) {
      const ready = key;
      key = await askLockKey(
        { mode: 'confirm', title, attachments },
        async () => ready,
      );
    }
    if (!key) return;
    lockSession.set(key);
    drafts.edit(id, await lockBody(key, id, (await repo.note(id)).body));
    await drafts.flush(id);
  };
  const removeLock = async (id: string) => {
    const key =
      lockSession.key() ?? (await enterLockPassword(t('Remove the lock')));
    if (!key) return;
    await lockSession.flush();
    const note = await repo.note(id);
    let body: NoteBody;
    try {
      body = await unlockBody(key, id, note.body);
    } catch {
      throw new Error(t('That password does not open this note.'));
    }
    await drafts.flush(id);
    // The one save allowed to turn a locked note back into plain text.
    noteSaved(
      await repo.updateNote(id, {
        body,
        editedAt: new Date().toISOString(),
        unlock: true,
      }),
    );
  };
  const noteActions = (note: NoteSummary) => (
    <>
      <NoteActions
        note={note}
        folders={folders.data ?? []}
        disabled={actions.isPending}
        locked={lockedNotes.has(note.id)}
        toggleLock={() => toggleNoteLock(note.id)}
        encrypted={
          note.locked === true ||
          (activeNoteRef.current?.id === note.id &&
            isLockedBody(activeNoteRef.current.body))
        }
        toggleEncryption={(encrypted) => {
          run(() => (encrypted ? removeLock(note.id) : lockNote(note.id)));
        }}
        newNote={() => {
          closeMenu();
          newNote();
        }}
        copyLink={() => {
          closeMenu();
          run(async () => {
            await copyToClipboard(
              new URL(notePath(note.id), window.location.href).href,
            );
          });
        }}
        pin={() => {
          // Stays open, like the switches, so the new state shows.
          mutateNote(note, () =>
            repo.updateNote(note.id, { pinned: !note.pinned }),
          );
        }}
        move={(folderId) => {
          closeMenu();
          mutateNote(note, () => repo.updateNote(note.id, { folderId }));
        }}
        remove={() => {
          closeMenu();
          if (note.deletedAt) mutateNote(note, () => repo.restoreNote(note.id));
          else requestDelete([note]);
        }}
        purge={() => {
          closeMenu();
          requestDelete([note], true);
        }}
      />
      {!note.deletedAt && (
        <NoteTags
          note={note}
          tags={tags.data ?? []}
          disabled={actions.isPending}
          change={(id, attached) =>
            mutateNote(note, () => repo.tagNote(note.id, id, attached))
          }
          add={(name) =>
            mutateNote(note, async () => {
              const tag = await repo.createTag({
                id: crypto.randomUUID(),
                name,
              });
              void client.invalidateQueries({ queryKey: ['tags'] });
              await repo.tagNote(note.id, tag.id, true);
            })
          }
        />
      )}
    </>
  );
  const rows = useMemo(() => {
    if (q) return hits.data ?? [];
    const sorted = [
      ...(provisional?.scope === scope &&
      !notes.data?.some((note) => note.id === provisional.note.id)
        ? [provisional.note]
        : []),
      ...(notes.data ?? []),
    ].sort(
      (a, b) =>
        Number(b.pinned) - Number(a.pinned) ||
        Date.parse(b.editedAt) - Date.parse(a.editedAt),
    );
    // Newest edit first, then the dragged notes in their dropped order,
    // within Pinned and within Notes. An edit puts a note back on top.
    return [
      ...sortManually(sorted.filter((note) => note.pinned)),
      ...sortManually(sorted.filter((note) => !note.pinned)),
    ];
  }, [q, hits.data, notes.data, provisional, scope]);
  // On startup and when a sidebar view is picked, open the first pinned note,
  // or else the first note. Phone layouts keep starting on the list.
  useEffect(() => {
    const target = openFirstIn.current;
    if (!target) return;
    // Only startup yields to a view named in the URL. After a sidebar pick the
    // URL can still hold the previous note, because the router applies
    // navigation in a later render than the scope.
    if (q || (target === 'startup' && (kind || rawId))) {
      openFirstIn.current = undefined;
      return;
    }
    if (!notes.data || (target !== 'startup' && target !== scope)) return;
    // Wait until a restored view is known to exist (or has fallen back).
    if (target === 'startup' && !scopeExists) return;
    openFirstIn.current = undefined;
    // The Lists tab opens nothing by itself.
    if (target !== 'startup' && listsModeRef.current) return;
    // Opening an empty folder starts its first note.
    if (target !== 'startup' && target.kind === 'folder' && !rows.length) {
      newNoteRef.current();
      return;
    }
    const remembered =
      target === 'startup'
        ? rows.find(({ id }) => id === restored?.noteId)
        : undefined;
    // Phones start on the list, unless there is a note to go back to.
    if (remembered) {
      navigate(notePath(remembered.id), { replace: true });
      if (isPhoneLayout()) usePanes.getState().show('editor');
      return;
    }
    const first = rows[0];
    if (first && !isPhoneLayout())
      navigate(notePath(first.id), { replace: true });
  }, [
    kind,
    rawId,
    q,
    scope,
    scopeExists,
    notes.data,
    rows,
    navigate,
    restored,
  ]);
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  // Cmd+Backspace (or Cmd+Delete) in the note list deletes the focused note.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (
        !(event.metaKey || event.ctrlKey) ||
        event.altKey ||
        event.shiftKey ||
        event.repeat ||
        (event.key !== 'Backspace' && event.key !== 'Delete')
      )
        return;
      const active = document.activeElement;
      if (!(active instanceof HTMLElement) || !active.closest('.note-list'))
        return;
      if (active.closest('input, textarea, [contenteditable="true"]')) return;
      const selection = pickedRef.current;
      if (selection.size) {
        const notes = rowsRef.current.filter(
          (row) => selection.has(row.id) && !row.deletedAt,
        );
        if (!notes.length) return;
        event.preventDefault();
        requestDeleteRef.current(notes);
        return;
      }
      const id =
        active.closest<HTMLElement>('[data-note-id]')?.dataset.noteId ?? noteId;
      const note = rowsRef.current.find((row) => row.id === id);
      if (!note || note.deletedAt) return;
      event.preventDefault();
      requestDeleteRef.current([note]);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [noteId]);
  const pickedRef = useRef(picked);
  pickedRef.current = picked;
  // Esc clears the selection; Cmd+A in the note list selects every note.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && pickedRef.current.size) {
        if (document.querySelector('dialog[open]')) return;
        clearPicked();
        return;
      }
      if (
        event.key.toLowerCase() !== 'a' ||
        !(event.metaKey || event.ctrlKey) ||
        event.altKey ||
        event.shiftKey
      )
        return;
      const active = document.activeElement;
      if (
        !(active instanceof HTMLElement) ||
        !active.closest('.note-list') ||
        active.closest('input, textarea, [contenteditable="true"]')
      )
        return;
      event.preventDefault();
      setPicked(new Set(rowsRef.current.map(({ id }) => id)));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [clearPicked]);
  // A new folder, tag, section or search starts a new selection.
  useEffect(() => clearPicked(), [scope, q, clearPicked]);
  const listError = q ? hits.error : notes.error;
  const taxonomyError =
    sections.error ??
    folders.error ??
    tags.error ??
    smart.error ??
    settings.error;
  const isProvisional = !!provisional && provisional.note.id === noteId;
  const activeNote = isProvisional ? provisional.note : selected.data;
  activeNoteRef.current = activeNote;
  const scopeName =
    scope.kind === 'all'
      ? t('All Notes')
      : scope.kind === 'pinned'
        ? t('Pinned')
        : scope.kind === 'trash'
          ? t('Recently Deleted')
          : scope.kind === 'unsectioned'
            ? 'Unsectioned'
            : scope.kind === 'section'
              ? sections.data?.find(({ id }) => id === scope.id)?.name
              : scope.kind === 'folder'
                ? findFolder(folders.data ?? [], scope.id)?.name
                : scope.kind === 'tag'
                  ? tags.data?.find(({ id }) => id === scope.id)?.name
                  : smart.data?.find(({ id }) => id === scope.id)?.name;
  const scopeImage =
    !q && scope.kind === 'folder'
      ? findFolder(folders.data ?? [], scope.id)?.image
      : undefined;
  const showFolderPill = q !== '' || scope.kind !== 'folder';
  const pills = useMemo<RowPills>(
    () => ({
      folders: new Map(
        flattenFolders(folders.data ?? []).map(({ folder }) => [
          folder.id,
          folder.name,
        ]),
      ),
      tags: new Map((tags.data ?? []).map((tag) => [tag.id, tag.name])),
      showFolder: showFolderPill,
    }),
    [folders.data, tags.data, showFolderPill],
  );
  // Search results retain their existing ranking and pagination.
  const listGroups = useMemo(() => {
    const pinnedCount = q ? 0 : rows.filter((note) => note.pinned).length;
    return pinnedCount
      ? [
          { label: t('Pinned'), notes: rows.slice(0, pinnedCount) },
          { label: t('Notes'), notes: rows.slice(pinnedCount) },
        ]
      : [{ label: undefined, notes: rows }];
  }, [q, rows]);
  const pickedNotes = rows.filter((note) => picked.has(note.id));
  // Dragging a row saves its new place. The column shows the new order
  // at once; the store catches up after.
  const shownLists = useMemo(() => {
    const all = listRows.data ?? [];
    return [
      ...sortManually(all.filter((list) => list.pinned)),
      ...sortManually(all.filter((list) => !list.pinned)),
    ];
  }, [listRows.data]);
  const reorderLists = (id: string, from: number, to: number) => {
    if (shownLists[from]?.id !== id) return;
    // Within its block: pinned lists stay above the others.
    const pinned = shownLists.filter((list) => list.pinned).length;
    const start = shownLists[from]!.pinned ? 0 : pinned;
    const block = shownLists[from]!.pinned
      ? shownLists.slice(0, pinned)
      : shownLists.slice(pinned);
    const changes = moveRow(block, from - start, to - start);
    if (!changes.length) return;
    client.setQueryData<ListSummary[]>(
      ['lists', scope.kind === 'folder' ? scope.id : null],
      (old) => (old ? applyPositions(old, changes) : old),
    );
    run(async () => {
      for (const { id, position } of changes)
        await repo.updateList!(id, { position });
      listChanged();
    });
  };
  const canReorder =
    !q &&
    scope.kind !== 'trash' &&
    !provisional &&
    !(picked.size > 0 && isPhoneLayout());
  const reorderNotes = (
    group: readonly NoteSummary[],
    id: string,
    from: number,
    to: number,
  ) => {
    if (group[from]?.id !== id) return;
    const changes = moveRow(group, from, to);
    if (!changes.length) return;
    client.setQueryData<NoteSummary[]>(['notes', scope], (old) =>
      old ? applyPositions(old, changes) : old,
    );
    run(async () => {
      await bulkNotes(
        changes.map(({ id, position }: PositionChange) => ({
          id,
          action: 'position' as const,
          position,
        })),
      );
    });
  };
  const selectionPanel =
    pickedNotes.length >= 2 || (pickedNotes.length && isPhoneLayout()) ? (
      <SelectionPanel
        count={pickedNotes.length}
        trash={scope.kind === 'trash'}
        allPinned={pickedNotes.every((note) => note.pinned)}
        folders={folders.data ?? []}
        disabled={actions.isPending}
        cancel={clearPicked}
        move={(folderId) => {
          clearPicked();
          run(() =>
            bulkNotes(
              pickedNotes.map(({ id }) => ({
                id,
                action: 'move' as const,
                folderId,
              })),
            ),
          );
        }}
        pin={() => {
          const pinned = !pickedNotes.every((note) => note.pinned);
          clearPicked();
          run(() =>
            bulkNotes(
              pickedNotes.map(({ id }) => ({
                id,
                action: 'pin' as const,
                pinned,
              })),
            ),
          );
        }}
        remove={() => requestDelete(pickedNotes)}
        restore={() => {
          clearPicked();
          run(() =>
            bulkNotes(
              pickedNotes.map(({ id }) => ({ id, action: 'restore' as const })),
            ),
          );
        }}
        purge={() => requestDelete(pickedNotes, true)}
      />
    ) : undefined;
  const renderEditor = (note: Note, noteDrafts: Drafts) => (
    <NoteEditor
      note={note}
      drafts={noteDrafts}
      sortTasks={settings.data?.data.moveCheckedItems === true}
      spelling={spelling}
      onSpellingChange={saveSpelling}
      openNote={openNote}
      attachments={attachments}
      focusOnOpen={focusNote === note.id}
      saveStatus={saveStatus}
      syncMessage={sync.status === 'error' ? sync.message : undefined}
      backlinks={backlinks.data}
      retry={() => void flush()}
      scrollPositions={scrollPositions.current}
      locked={lockedNotes.has(note.id)}
      menuOpen={menu?.id === note.id && menu.source === 'editor'}
      onNoteActions={
        isProvisional
          ? undefined
          : (anchor) =>
              setMenu(
                menu?.anchor === anchor
                  ? undefined
                  : { id: note.id, anchor, source: 'editor' },
              )
      }
    />
  );
  const menuNote = menu
    ? selected.data?.id === menu.id
      ? selected.data
      : rows.find((note) => note.id === menu.id)
    : undefined;
  const saveStatus =
    sync.status === 'offline'
      ? 'offline'
      : sync.status === 'error' || sync.status === 'auth'
        ? 'error'
        : noteId && sync.pushingNoteId === noteId
          ? 'saving'
          : pendingNote.data
            ? 'local'
            : 'saved';

  return (
    <div className="workspace" data-mobile={panes.mobile}>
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
            disabled={!canGo(noteHistory, -1)}
            onClick={() => travel(-1)}
          >
            <ChevronLeft aria-hidden="true" />
          </button>
          <button
            className="toolbar-icon"
            aria-label={t('Forward')}
            title={t('Forward')}
            disabled={!canGo(noteHistory, 1)}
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
            panes.mobile === 'editor'
              ? t('Back to notes')
              : t('Back to folders')
          }
        >
          <ChevronLeft aria-hidden="true" />
          {panes.mobile === 'editor'
            ? kind === 'list'
              ? t('Lists')
              : t('Notes')
            : t('Folders')}
        </button>
        {attachments && (
          <div className="toolbar-group">
            <button
              className="toolbar-icon"
              aria-label={t('Attachments')}
              title={t('Attachments')}
              aria-pressed={kind === 'attachments'}
              onClick={
                kind === 'attachments' ? closeAttachments : openAttachments
              }
            >
              <AttachmentsIcon />
            </button>
          </div>
        )}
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
            onOpenChange={setWorkspaceMenuOpen}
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
            {engine && (
              <button
                className="menu-item"
                onClick={() => void flush()}
                disabled={sync.status === 'syncing' || sync.status === 'auth'}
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
                setSettingsOpen(true);
              }}
            >
              <SlidersHorizontal aria-hidden="true" />
              {t('Settings')}
            </button>
            <hr className="menu-separator" />
            <button
              className="menu-item sign-out"
              disabled={actions.isPending}
              onClick={() =>
                run(async () => {
                  if (!(await settleDraftsForSignOut(drafts))) return;
                  if (
                    runtime &&
                    (await runtime.pendingCount()) &&
                    !window.confirm(
                      t(
                        'There are unsynced changes on this device. Sign out and keep them for your next sign-in?',
                      ),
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
              <LogOut aria-hidden="true" />
              {t('Sign out')}
            </button>
          </ToolbarPopover>
        </div>
        <label className="search-pill" data-list-hidden={!panes.list}>
          <Search aria-hidden="true" />
          <input
            ref={searchInput}
            aria-label={t('Search notes')}
            type="search"
            maxLength={500}
            placeholder={t('Search notes')}
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setSearchPage(0);
            }}
          />
        </label>
      </header>
      {desktop && <DesktopUpdateBanner drafts={drafts} />}
      {settingsOpen && (
        <SettingsDialog
          only={settingsOpen === 'import' ? 'import' : undefined}
          spelling={spelling}
          onSpellingChange={saveSpelling}
          moveCheckedItems={settings.data?.data.moveCheckedItems === true}
          moveCheckedItemsDisabled={!settings.data || actions.isPending}
          onMoveCheckedItemsChange={(checked) =>
            run(async () => {
              client.setQueryData(
                ['settings'],
                await repo.updateSettings({
                  ...settings.data?.data,
                  moveCheckedItems: checked,
                }),
              );
            })
          }
          onImport={async (files) => {
            // Loaded on use: it pulls in the editor schema.
            const { importMarkdownNotes } =
              await import('../features/import/apple-notes.js');
            const result = await importMarkdownNotes(files, {
              repo,
              attachments,
              folderId: scope.kind === 'folder' ? scope.id : null,
            });
            updateLists();
            return result;
          }}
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
      {engine && sync.initial && sync.status === 'syncing' && (
        <div className="initial-sync" role="status">
          <label>
            Downloading notes{' '}
            <progress
              max={sync.total || 1}
              value={
                sync.total === undefined
                  ? undefined
                  : Math.min(sync.rows, sync.total || 1)
              }
            />
          </label>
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
            {t(
              'Sign in again to sync. Your local notes and pending changes are kept.',
            )}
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
          <button onClick={() => setActionError('')}>{t('Dismiss')}</button>
        </div>
      )}
      {provisional?.failed && (
        <div className="notice" role="status">
          {t(
            'Could not create the new note on this device. Keep this window open to retry.',
          )}
          <button
            disabled={create.isPending}
            onClick={() => persistNewNote(provisional.input, provisional.scope)}
          >
            {t('Retry note creation')}
          </button>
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
        <ResizableNoteList hidden={!panes.list} editorRef={editorPane}>
          <header className="list-tools">
            {scopeImage && (
              <img className="list-cover" src={scopeImage} alt="" />
            )}
            <div className="list-heading">
              <h1>{q ? t('Search Results') : (scopeName ?? t('Notes'))}</h1>
              {listsMode
                ? listRows.isSuccess && (
                    <p>
                      {listRows.data.length}{' '}
                      {listRows.data.length === 1 ? t('list') : t('lists')}
                    </p>
                  )
                : (q ? hits.isSuccess : notes.isSuccess) && (
                    <p>
                      {rows.length} {rows.length === 1 ? 'note' : 'notes'}
                      {q ? ' on this page' : ''}
                    </p>
                  )}
            </div>
            <button
              className="toolbar-icon list-new"
              aria-label={listsMode ? t('New list') : t('New note')}
              title={listsMode ? t('New list') : t('New note')}
              onClick={newNote}
              disabled={
                !listsMode &&
                (create.isPending || !!provisional || (!runtime && needsLogin))
              }
            >
              {listsMode ? (
                <ListPlus aria-hidden="true" />
              ) : (
                <SquarePen aria-hidden="true" />
              )}
            </button>
            {listsTab && (
              <ColumnTabs value={columnTab} change={changeColumnTab} />
            )}
          </header>
          {listsMode ? (
            <>
              {listRows.isSuccess && !listRows.data.length && (
                <p className="list-empty">{t('No lists here.')}</p>
              )}
              <ListRows
                rows={shownLists}
                selected={listId}
                openList={openList}
                reorder={reorderLists}
                pin={(list) =>
                  run(async () => {
                    await repo.updateList!(list.id, { pinned: !list.pinned });
                    listChanged();
                  })
                }
                remove={(lists) => {
                  const remove = (forGood: boolean) =>
                    run(async () => {
                      for (const list of lists) {
                        await repo.deleteList!(list.id);
                        if (forGood) await repo.purgeList!(list.id);
                      }
                      listChanged();
                      if (lists.some((list) => list.id === listId))
                        navigate('/app');
                    });
                  setDeleteRequest({
                    noun: 'list',
                    titles: lists.map((list) => list.title),
                    confirm: () => remove(false),
                    confirmPermanent: repo.purgeList
                      ? () => remove(true)
                      : undefined,
                  });
                }}
              />
            </>
          ) : listError ? (
            <p className="list-empty" role="alert">
              {errorText(listError)}
            </p>
          ) : (q ? hits.isPending : notes.isPending) ? (
            <NoteListSkeleton />
          ) : (
            rows.length === 0 && (
              <p className="list-empty">
                {q ? t('No matching notes.') : t('No notes here.')}
              </p>
            )
          )}
          {!listsMode &&
            listGroups.map((group) => (
              <NoteRows
                key={group.label ?? 'all'}
                label={group.label}
                rows={group.notes}
                virtual={rows.length > 100}
                selected={noteId}
                menu={menu?.source === 'list' ? menu.id : undefined}
                openNote={openNote}
                setMenu={setMenu}
                lockedNotes={lockedNotes}
                attachments={attachments}
                pills={pills}
                picked={picked}
                selecting={picked.size > 0 && isPhoneLayout()}
                pick={pick}
                reveal={reveal}
                reorder={
                  canReorder
                    ? (id, from, to) => reorderNotes(group.notes, id, from, to)
                    : undefined
                }
              />
            ))}
          {scope.kind === 'trash' && !q && !!deletedLists.data?.length && (
            <>
              <h2 className="list-rows-heading">{t('Lists')}</h2>
              <ListRows
                rows={deletedLists.data}
                selected={listId}
                openList={openList}
                restore={(lists) =>
                  run(async () => {
                    for (const list of lists) await repo.restoreList!(list.id);
                    listChanged();
                  })
                }
                purge={(lists) =>
                  setDeleteRequest({
                    noun: 'list',
                    permanent: true,
                    titles: lists.map((list) => list.title),
                    confirm: () =>
                      run(async () => {
                        for (const list of lists)
                          await repo.purgeList!(list.id);
                        listChanged();
                        if (lists.some((list) => list.id === listId))
                          navigate('/app');
                      }),
                  })
                }
              />
            </>
          )}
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
          {selectionPanel && !isPhoneLayout() ? (
            selectionPanel
          ) : kind === 'list' && listId ? (
            <Suspense fallback={<EditorSkeleton />}>
              <ListView
                key={listId}
                id={listId}
                focusTitle={newListId === listId}
                onError={(error) => setActionError(errorText(error))}
              />
            </Suspense>
          ) : kind === 'attachments' && attachments ? (
            <Suspense fallback={<EditorSkeleton />}>
              <AttachmentsView
                service={attachments}
                openNote={openAttachmentNote}
                back={closeAttachments}
                loading={attachmentNotes.isPending}
                notes={attachmentTitles}
                noteBody={attachmentNoteBody}
              />
            </Suspense>
          ) : rawId && !noteId ? (
            <p role="alert">{t('Invalid note link.')}</p>
          ) : selected.isError && !activeNote ? (
            <p role="alert">{errorText(selected.error)}</p>
          ) : !activeNote ? (
            noteId ? (
              <EditorSkeleton />
            ) : (
              <p className="empty-editor">{t('Select or create a note.')}</p>
            )
          ) : (
            <article key={activeNote.id}>
              <Suspense fallback={<EditorSkeleton />}>
                {isLockedBody(activeNote.body) ? (
                  <LockedNote
                    // A new folder, tag or section, or (on a phone) going back
                    // to the list, remounts it: that locks the note again.
                    key={`${JSON.stringify(scope)}:${
                      isPhoneLayout() && panes.mobile !== 'editor'
                        ? 'away'
                        : 'open'
                    }`}
                    note={activeNote}
                    verifier={lockVerifier}
                    repository={repo}
                    onSaved={noteSaved}
                  >
                    {renderEditor}
                  </LockedNote>
                ) : (
                  renderEditor(activeNote, drafts)
                )}
              </Suspense>
            </article>
          )}
          <DropOverlay
            title={
              activeNote ? activeNote.title || t('Untitled note') : undefined
            }
            onFiles={(files) => {
              const message = oversizedFilesMessage(files);
              const allowed = message
                ? files.filter((file) => file.size <= MAX_UPLOAD_BYTES)
                : files;
              if (message) setActionError(message);
              if (!allowed.length) return;
              if (activeNote) dispatchAttachFiles(allowed);
              else {
                queueFilesForNextNote(allowed);
                newNote();
              }
            }}
          />
        </main>
        {selectionPanel && isPhoneLayout() && (
          <div className="selection-bar">{selectionPanel}</div>
        )}
        {lockPrompt && <LockPasswordDialog prompt={lockPrompt} />}
        {deleteRequest && (
          <ConfirmDeleteDialog
            request={deleteRequest}
            close={() => setDeleteRequest(undefined)}
          />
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
            {noteActions(menuNote)}
          </NoteMenu>
        )}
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

/** With several notes selected: their count and the bulk actions. */
function SelectionPanel({
  count,
  trash,
  allPinned,
  folders,
  disabled,
  cancel,
  move,
  pin,
  remove,
  restore,
  purge,
}: {
  count: number;
  trash: boolean;
  allPinned: boolean;
  folders: Folder[];
  disabled: boolean;
  cancel: () => void;
  move: (folderId: string | null) => void;
  pin: () => void;
  remove: () => void;
  restore: () => void;
  purge: () => void;
}) {
  return (
    <section className="selection-panel" aria-label={t('Selected notes')}>
      <div className="selection-panel-head">
        <h2>
          {count} {count === 1 ? 'note' : 'notes'} selected
        </h2>
        <button type="button" className="selection-cancel" onClick={cancel}>
          {t('Cancel')}
        </button>
      </div>
      <div
        className="selection-actions"
        role="group"
        aria-label={t('Bulk actions')}
      >
        {trash ? (
          <>
            <button type="button" disabled={disabled} onClick={restore}>
              Restore
            </button>
            <button
              type="button"
              className="destructive"
              disabled={disabled}
              onClick={purge}
            >
              {t('Delete Immediately')}
            </button>
          </>
        ) : (
          <>
            <select
              aria-label={t('Move to folder')}
              disabled={disabled}
              value=""
              onChange={(event) => {
                const { value } = event.target;
                if (value) move(value === 'none' ? null : value);
              }}
            >
              <option value="" disabled>
                {t('Move to folder…')}
              </option>
              <option value="none">{t('No folder')}</option>
              {flattenFolders(folders).map(({ folder, depth }) => (
                <option key={folder.id} value={folder.id}>
                  {'\u2003'.repeat(depth) + folder.name}
                </option>
              ))}
            </select>
            <button type="button" disabled={disabled} onClick={pin}>
              {allPinned ? t('Unpin') : t('Pin')}
            </button>
            <button
              type="button"
              className="destructive"
              disabled={disabled}
              onClick={remove}
            >
              {t('Delete')}
            </button>
          </>
        )}
      </div>
    </section>
  );
}

function flattenFolders(
  folders: Folder[],
  depth = 0,
): { folder: Folder; depth: number }[] {
  return folders.flatMap((folder) => [
    { folder, depth },
    ...flattenFolders(folder.children, depth + 1),
  ]);
}

function MoveToMenu({
  folders,
  current,
  disabled,
  move,
}: {
  folders: Folder[];
  current: string | null;
  disabled: boolean;
  move: (id: string | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const currentName = current
    ? (findFolder(folders, current)?.name ?? t('No folder'))
    : t('No folder');
  const options = [
    { id: null, name: t('No folder'), depth: 0 },
    ...flattenFolders(folders).map(({ folder, depth }) => ({
      id: folder.id as string | null,
      name: folder.name,
      depth,
    })),
  ];
  return (
    <div className="note-menu-move">
      <MenuItem
        className="note-menu-tag-toggle"
        disabled={disabled}
        aria-expanded={open}
        aria-label={t('Move to')}
        onClick={() => setOpen(!open)}
        icon={<FolderInput aria-hidden="true" />}
        trailing={
          <>
            <span className="note-menu-destination">{currentName}</span>
            <ChevronDown aria-hidden="true" className="note-menu-chevron" />
          </>
        }
      >
        {t('Move to')}
      </MenuItem>
      {open && (
        <div
          className="note-menu-folders"
          role="group"
          aria-label={t('Move note to folder')}
        >
          {options.map((option) => {
            const selected = option.id === current;
            return (
              <MenuItem
                key={option.id ?? ''}
                disabled={disabled}
                aria-pressed={selected}
                style={{ '--depth': option.depth } as React.CSSProperties}
                onClick={() => {
                  setOpen(false);
                  if (!selected) move(option.id);
                }}
                trailing={selected && <Check aria-hidden="true" />}
              >
                {option.name}
              </MenuItem>
            );
          })}
        </div>
      )}
    </div>
  );
}

function NoteActions({
  note,
  folders,
  disabled,
  locked,
  toggleLock,
  encrypted,
  toggleEncryption,
  newNote,
  copyLink,
  pin,
  move,
  remove,
  purge,
}: {
  note: NoteSummary;
  folders: Folder[];
  disabled: boolean;
  locked: boolean;
  toggleLock: () => void;
  encrypted: boolean;
  toggleEncryption: (encrypted: boolean) => void;
  newNote: () => void;
  copyLink: () => void;
  pin: () => void;
  move: (id: string | null) => void;
  remove: () => void;
  purge: () => void;
}) {
  if (note.deletedAt)
    return (
      <>
        <MenuItem disabled={disabled} onClick={remove}>
          Restore
        </MenuItem>
        <MenuItem
          disabled={disabled}
          className="destructive"
          onClick={purge}
          icon={<Trash2 aria-hidden="true" />}
        >
          {t('Delete Immediately')}
        </MenuItem>
      </>
    );
  return (
    <>
      <MenuItem
        disabled={disabled}
        onClick={pin}
        icon={
          <Pin
            aria-hidden="true"
            className="pin-icon"
            data-pinned={note.pinned || undefined}
          />
        }
      >
        {note.pinned ? t('Unpin Note') : t('Pin Note')}
      </MenuItem>
      <MenuItem
        disabled={disabled}
        onClick={toggleLock}
        role="switch"
        aria-checked={locked}
        className="menu-switch"
        title={t(
          'Stops editing on this device; does not hide or encrypt the note',
        )}
        icon={<PencilIcon off={locked} />}
        trailing={<span className="switch-track" aria-hidden="true" />}
      >
        {t('Read only')}
      </MenuItem>
      <MenuItem
        disabled={disabled}
        onClick={() => toggleEncryption(encrypted)}
        role="switch"
        aria-checked={encrypted}
        className="menu-switch menu-switch-danger"
        title={t('Encrypts the note with your lock password')}
        icon={<LockIcon open={!encrypted} />}
        trailing={<span className="switch-track" aria-hidden="true" />}
      >
        {t('Lock Note')}
      </MenuItem>
      <MenuSeparator />
      <MenuItem
        disabled={disabled}
        onClick={newNote}
        icon={<SquarePen aria-hidden="true" />}
      >
        {t('New Note')}
      </MenuItem>
      <MenuItem
        disabled={disabled}
        onClick={copyLink}
        icon={<Copy aria-hidden="true" />}
      >
        {t('Copy Note Link')}
      </MenuItem>
      <MenuSeparator />
      <MoveToMenu
        folders={folders}
        current={note.folderId ?? null}
        disabled={disabled}
        move={move}
      />
      <MenuItem
        disabled={disabled}
        onClick={remove}
        icon={<Trash2 aria-hidden="true" />}
      >
        {t('Delete')}
      </MenuItem>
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
  const attached = tags.filter((tag) => note.tagIds.includes(tag.id));
  const matching = tags.filter(
    (tag) =>
      !note.tagIds.includes(tag.id) &&
      tag.name.toLowerCase().includes(text.trim().toLowerCase()),
  );
  return (
    <div className="note-tags">
      <MenuItem
        className="note-menu-tag-toggle"
        disabled={disabled}
        aria-expanded={show}
        onClick={() => setShow(!show)}
        icon={<TagIcon aria-hidden="true" />}
        trailing={
          <ChevronDown aria-hidden="true" className="note-menu-chevron" />
        }
      >
        {t('Add tag')}
      </MenuItem>
      {attached.length > 0 && (
        <div className="note-tag-chips">
          {attached.map((tag) => (
            <button
              key={tag.id}
              disabled={disabled}
              aria-label={t('Remove tag {name}', { name: tag.name })}
              onClick={() => change(tag.id, false)}
            >
              #{tag.name} ×
            </button>
          ))}
        </div>
      )}
      {show && (
        <div className="tag-picker">
          <input
            aria-label={t('Find or create tag')}
            placeholder={t('Find or create tag')}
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
