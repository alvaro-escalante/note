# How Note works

Note is a single-user notes app. One React web app is the core; the Mac app
(Electron) and the Android app (Capacitor) are thin shells around it. Every
edit is written to the device first and synced to a Fastify + PostgreSQL
server in the background, so nothing in the UI waits for the network.

```
apps/web        React PWA: the whole UI, editor, local database, sync client
apps/api        Fastify API + PostgreSQL (Drizzle); also serves the built web app
apps/desktop    Electron shell for macOS (menu bar sync, downloads, updates)
apps/mobile     Capacitor shell for Android (secure token storage, system bars)
packages/shared Zod schemas shared by the API and the web app (REST + sync)
scripts         Build, release and install scripts for the Mac and Android apps
docs            This file and the performance notes (local-first-performance.md)
```

## How the code is laid out

Folders are named for what the app does, not for kinds of file. Each app's
`src/` holds only its entry point; everything else sits in a folder:

```
apps/web/src
  main.tsx        entry: boots the app
  app/            App (session gate), Workspace (the panes), panes store,
                  skeletons; app-bar/, notes-column/, search/ and hooks/
                  (the workspace's state, shared through WorkspaceContext)
  features/       one folder per part of the app, each with its components,
                  logic, stylesheets, tests and hooks/:
    auth/ notes/ sidebar/ editor/ lists/ attachments/ lock/ spelling/
    settings/ import/ downloads/ whats-new/
                  Big features are split again into sub-feature folders:
    editor/       code-blocks/ markdown/ tables/ headings/ footer/ toolbar/
    notes/        list/ (rows, drag, order) menu/ selection/
    attachments/  upload/ preview/ file-card/ download/
  data/           local database, repositories, sync engine and workers
  platform/       Mac and Android bridges, clipboard, system bars, shell CSS
  shared/         pieces every feature uses: menu, i18n, errors, layout,
                  scrollbars, hooks/ (e.g. use-stable-callback)
  styles/         global sheets (base, utilities, font) and index.css
apps/api/src      index.ts + auth/ notes/ lists/ attachments/ sidebar/ tags/
                  sync/ (routes per feature), server/ (app, config, CORS,
                  errors, web files), database/ (connection, schema, upkeep)
apps/desktop/src  main.ts and preload.cts + auth/ profile/ protocol/
                  settings/ updates/ window/ i18n/ shared/ (contract, branding)
packages/shared   index.ts + schemas/ (rest, sync, lists)
```

Conventions:

- Functions are arrow functions (`const name = () => {}`). Components too.
- Every custom hook has its own file, `hooks/use-<name>.ts`, in the folder of
  the feature (or sub-feature) it serves.
- Files stay small, around 300 lines at most; split a bigger one by what its
  parts do.
- An arrow whose body is only a return uses a concise body (`() => (...)`).
  ESLint enforces this (`arrow-body-style`) along with no nested template
  literals and no nested ternaries (Sonar S4624 and S3358).
- No classes in our own code where it can be avoided. Errors are plain
  `Error`s made by `apiError()`, `httpError()` and `attachmentHttpError()`
  and recognised by `isApiError()` and the like. Dexie databases are opened
  by functions (`openLocalDatabase()`). Stateful services such as the spell
  checker, drafts and desktop auth are prototype objects: an explicit type,
  an object holding the methods, and `newX()` that makes one with
  `Object.create`. Upload progress is plain data plus functions.
  Library classes (Dexie, tus, ProseMirror, marked) are used as the library
  expects.
- Five data-layer services stay classes on purpose: `SyncEngine`,
  `LocalRepository`, `ApiRepository`, `LocalProjection` and
  `AttachmentService`. TypeScript cannot infer their types from a prototype
  object, so converting them would mean hundreds of lines of hand-written
  types beside the sync code. The tus upload store in the API extends the
  library's `DataStore`, as tus requires.
- Stylesheets live next to the code they style. `styles/index.css` imports
  every sheet in cascade order; keep new rules in the sheet of their feature
  and add a new sheet to `index.css` where it belongs in that order.

## The web app (`apps/web`)

`src/main.tsx` boots the app: it paints a skeleton, starts loading the editor,
opens the local database and renders `App` (`app/app.tsx`). The workspace
(`app/workspace.tsx`) holds the three panes: the sidebar
(`features/sidebar/`: sections, folders, tags, smart folders), the note list
(`features/notes/list/note-rows.tsx`, virtualised above 100 rows) and the
editor. Its state lives in `app/hooks/use-workspace-state.ts` and reaches the
panes through `WorkspaceContext` (read with `useWorkspace()`). Panes that
need not change on every note switch (sidebar, note rows, the "..." menu)
are memoized and get stable callbacks (`useStableCallback`).

React Query is the UI's read cache. Its query functions call the
`LocalRepository`, never the network, so lists and notes come from IndexedDB.
Zustand holds small UI state such as pane visibility (`app/panes.ts`).

### Local-first storage (`src/data`)

- `localDatabase.ts`: the Dexie (IndexedDB) schema, one database per account
  and server. Note rows are split into summaries (list), bodies (editor) and
  search rows so the list never loads full bodies. The `outbox` table holds
  pending changes; `outboxSummaries` is a light copy without bodies.
- `localRepository.ts`: the `NotesRepository` the UI uses. Reads come from the
  local tables merged with pending outbox changes (`localProjection.ts`).
  Writes update IndexedDB and append an operation to the outbox.
- `localContent.ts` / `content.worker.ts`: derive preview text, links,
  thumbnails and a body hash from a note's JSON, in a worker.
- `search.worker.ts`: full-text search over the local search rows, with a
  bounded token cache, in a worker.
- `features/editor/drafts.ts`: keystrokes go to an in-memory draft that is saved to
  IndexedDB after 1 s of inactivity (`data/save-config.ts`), and flushed when you
  switch notes, leave the window or sign out.

### Sync

- Protocol (`packages/shared/src/schemas/sync.ts`, `apps/api/src/sync/sync.ts`):
  `GET /sync/pull?cursor=` returns pages of changed rows ordered by a server
  sequence number; `POST /sync/push` takes operations, each with a unique
  `opId`. The server records `opId`s, so a retried push is applied once.
- Engine (`sync-engine.ts`): one `SyncEngine` per account. It pulls, then
  pushes the outbox in small batches. Pushes wait for 10 s of typing
  inactivity, at most 60 s, unless you flush (switch note, Sync now,
  reconnect). Failures back off with jitter; 401 pauses sync, not editing.
- Leadership (`leader.ts`): only one tab or window syncs at a time, using
  `navigator.locks` (or a Dexie lease where locks are missing).
- Worker (`sync.worker.ts`, `sync-worker.ts`): network calls, JSON parsing and
  writing pulled pages into IndexedDB run in a worker; only receipts go back
  to the main thread.
- Conflicts (`apps/api/src/notes/notes.ts`): last edit wins by `editedAt`. The
  losing body is kept as a superseded revision (up to 20 per note), so nothing
  is silently lost.

### Editor (`src/features/editor`)

Tiptap (ProseMirror) for rich text; `extensions.ts` lists the node types.
Code blocks (`code-blocks/code-block.ts`) are CodeMirror views inside ProseMirror. Offscreen
blocks show plain text and mount CodeMirror only when visible or focused.
Language grammars load on demand from `@codemirror/language-data`. Markdown
paste is `markdown/markdown-paste.ts` (marked); export is
`markdown/export-note.ts`. The note editor itself is `note-editor.tsx`, with
its toolbar in `toolbar/`, the footer (save status, backlinks) in `footer/`
and collapsible headings in `headings/`.

### Attachments (`src/features/attachments`)

Files are stored locally first (`storage.ts`), then uploaded by
`service.ts` with the tus resumable protocol (`transport.ts`, loaded on the
first upload). The API side is `apps/api/src/attachments/` (`@tus/server`).
Small image previews are cached in IndexedDB.

### Locked notes (`src/features/lock`)

One lock password for all locked notes. `crypto.ts` derives an AES-GCM key
with PBKDF2-SHA256 (600,000 iterations) on the device. The note title stays
visible; the body is stored and synced as ciphertext. A verifier in the synced
settings checks the password; the password and key are never stored or sent.
When a note is locked the server deletes its plain-text revisions.

### Spell check (`src/features/spelling`)

Hunspell compiled to WebAssembly (`hunspell-wasm`) runs in `spell.worker.ts`
with the bundled English and Spanish dictionaries, loaded only when needed.
`extension.ts` marks misspelt words in the editor; `checker.ts` batches
requests to the worker. Settings and personal words sync with user settings.

## The API (`apps/api`)

Fastify app in `src/server/app.ts`; tables in `src/database/schema.ts`
(Drizzle, migrations in `drizzle/`). Routes, one folder each: `auth/` (cookie
sessions for the web, bearer tokens for the apps), `sync/`, `notes/`,
`lists/`, `sidebar/` (sections and folders), `tags/` (tags and smart
folders), `attachments/`. In production it also serves `apps/web/dist`
(`server/web.ts`). `apps/api/Dockerfile` builds both;
Coolify deploys it when `main` is pushed.

## Mac app (`apps/desktop`)

`src/main.ts` loads the built web app from a private `app://` scheme and
exposes a small IPC contract (`shared/contract.ts`, `preload.cts`). The token is
a private `0600` file in the app's data folder, not the Keychain
(`auth/token-store.ts`). It can keep syncing from the
menu bar after the window closes, saves downloads to a chosen folder and
updates itself from GitHub Releases (`updates/`: Check for Updates…,
Install & Restart). Data-bearing names stay
`notex` (userData folder, appId, `app://notex`) so existing data is kept.

## Android app (`apps/mobile`)

`src/bridge.ts` is loaded by `main.tsx` in the `mobile` build. It stores the
credential in Android secure storage, points the API at the server and wires
the back button and system bars. The web app is built with `--mode mobile`
into `dist-mobile` and wrapped by Capacitor.

## Build, release and install

| Command                                                    | What it does                                                          |
| ---------------------------------------------------------- | --------------------------------------------------------------------- |
| `pnpm dev:all`                                             | API + web dev servers (needs `docker compose up -d`)                  |
| `pnpm build`                                               | Build every package                                                   |
| `pnpm mac:build` / `android:build` / `devices:build`       | Build and install locally                                             |
| `pnpm mac:install` / `android:install` / `devices:install` | Install the last build only                                           |
| `pnpm desktop:release:patch\|minor\|major`                 | Bump, build DMG + APK, push `main` and tag, upload to GitHub Releases |

Builds are unsigned (ad-hoc signed DMG, universal). Before pushing `main`,
run `docker build -f apps/api/Dockerfile .` locally.

## Testing

- `pnpm test`: script checks, then each package's tests (Vitest for web and
  API, `node --test` for desktop). The API tests need PostgreSQL.
- `pnpm test:perf`: spell-check performance test.
- `pnpm lint`, and `tsc --noEmit` per package (the web one also checks `vite.config.ts`).
- `node apps/desktop/scripts/smoke.mjs <Note.app binary> --profile`: packaged
  smoke and typing/open timings (see `local-first-performance.md`).

## Performance

Budgets: nothing in the UI waits for the network and no heavy work runs on a
keystroke. What keeps it fast:

- Startup loads only the shell. Libraries are split into cacheable chunks in
  `vite.config.ts` (`react`, `data`, `prosemirror`, `codemirror`, `tus`), and
  `main.tsx` starts loading the editor while IndexedDB opens.
- Language grammars, Hunspell and dictionaries, attachments view and the
  upload client load on demand. The PWA precaches what offline use needs.
- Hashing, search, sync parsing and spell check run in workers. The note list
  is virtualised; the editor does not re-render React on keystrokes.

Bundle at `2f450fb` (minified, gzip in brackets):

|               |                                Before |                                 After |
| ------------- | ------------------------------------: | ------------------------------------: |
| Startup JS    |            722 kB (225 kB) in 1 chunk |           658 kB (208 kB) in 3 chunks |
| Editor JS     | 981 kB (322 kB), largest chunk 946 kB | 981 kB (321 kB), largest chunk 469 kB |
| Upload client |                            in startup |        60 kB (16 kB), on first upload |

Next candidate: Zod is about a third of the `data` chunk. Moving the shared
schemas to `zod/mini` would save roughly 20 kB gzip at startup but touches
every schema in `packages/shared` and the API.
