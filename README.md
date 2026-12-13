# Note

A single-user notes app with a React PWA, a TipTap editor, and CodeMirror syntax
highlighting. PostgreSQL backs the Fastify API. Both the web app and the macOS
desktop app support offline editing and resumable attachments. Notes exported
from Apple Notes can be imported from Settings > Import.

How the code is organised (apps, feature folders, conventions, sync) is in
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Local development

Use Node 22 (`nvm use`) and Corepack (`corepack enable`), or install the pnpm
version pinned in `package.json`. Docker Compose is for local PostgreSQL only.

```sh
openssl rand -hex 32  # Use as SESSION_SECRET in .env
# Create a root .env with DATABASE_URL, SESSION_SECRET, ADMIN_EMAIL and ADMIN_PASSWORD.
# Compose's local DATABASE_URL is postgresql://notex:notex-local-only@127.0.0.1:5432/notex
pnpm install
docker compose up -d
pnpm dev:all
```

The API binds to loopback in development. It retries while PostgreSQL starts,
runs migrations, and only creates the admin if no user exists. Changing the
bootstrap variables later does not change the account. The API uses the root
`.env` locally; process variables take precedence. Choose a unique admin
password of at least 12 characters. Visit `http://localhost:5173` for the
web app; Vite proxies API requests to `http://127.0.0.1:3000`. `pnpm dev`
starts only the API. To serve the built web app and API on the same
origin, run `pnpm build`, set `WEB_DIST_DIR=apps/web/dist` in `.env`, then run
`pnpm dev`. Static assets are public; browser HTML requests for client-side
routes fall back to `index.html`. Unknown API routes and missing assets still
return 404.

### Using the web app

The workspace follows the system light or dark appearance. On narrow screens,
folders, the note list, and the editor take turns filling the window.

- On a desktop, use the Sidebar and Note list buttons to hide either pane.
  Drag the divider between the note list and editor to resize the list, or
  focus the divider and use the Left and Right arrow keys. The width is saved
  on this device.
  Shortcuts use **Cmd** on macOS and **Ctrl** elsewhere: **Shift+N** for a
  new note, **K** for search, **Shift+B** for the sidebar, and **Shift+L** for
  the note list. Pane visibility and collapsed sections stay on the device.
- Formatting controls are at the top of the open note. The **Aa** dropdown
  checks the text style at the cursor or shared by the selection. To pin,
  move, delete, or tag a note, open its actions menu in the note list. In the
  editor, headings and subheadings are not collapsible by default. To enable
  it for one heading, place the cursor in it and turn on **Collapsible** in
  the **Aa** dropdown. Click its gray chevron in the left gutter to collapse
  or expand the section. Titles never have a chevron.
  The last edited date and time appear below the note body.
- Choose **Monostyled** in the **Aa** dropdown or use **Monostyled paragraph**
  in the toolbar to give the whole paragraph smaller Monaco text and a
  rounded gray background without turning it into a code block. Press
  **Enter** to add a line inside the gray background, or **Cmd+Enter**
  (**Ctrl+Enter** outside macOS) to start a regular paragraph. Use backticks
  for inline code.
- The **Rule** and **Code block** buttons are in the note
  toolbar. Use **Table operations** beside **Table** to manage rows and
  columns. To delete a table, click inside it and choose **Remove current
  table** in the toolbar, or **Table operations → Remove table**.
- Checklist item text is bold by default, whether checked or unchecked.
- Paste Markdown as text to turn headings, lists, checklists, tables, links,
  and code into editable note content. Use **View note** (the eye icon) to
  read the formatted note without editing it, and **Edit note** to switch back.
- Type single backticks for inline code, or a triple-backtick fence (for
  example, ` ```ts `) followed by Space or Enter for a CodeMirror block.
- **New Folder** in the sidebar toolbar creates a top-level folder. To nest
  it, choose **New Folder** from a section or folder's menu instead.
- Right-click a note in the list or use the **Note actions** button in the
  editor toolbar. **Lock Note** makes the editor read-only on this device
  until you choose **Unlock Note**. It does not hide or encrypt the note, and
  the lock does not sync to other devices.
- Spelling is checked in English and Spanish at once, on this device, with
  the bundled Hunspell dictionaries. Misspelt words get a red wavy underline
  a moment after you leave them; names, mixed case, code, Monostyled text,
  URLs, emails, all-caps and short words are never flagged. Right-click a
  flagged word for suggestions, **Add to Dictionary** or **Ignore** (this
  session only). Any right-click in a note has a **Spelling** submenu to turn
  spell check off or on for the app or for that note; Shift-right-click shows
  the browser's own menu. **More workspace options → Spelling…** sets the
  languages and lists your dictionary words. These choices sync to your other
  devices.
- Use **Add Link** in the note toolbar to enter a web address or search for a
  note by title. Selected text becomes the suggested link name. Type `>>` as
  a shortcut, or place the cursor in a web link and use the same toolbar
  button to edit or remove it. Use Cmd/Ctrl-click to follow web links while
  editing.
- Sign in online once on each browser. Notes and edits are stored in that
  browser's IndexedDB database, including pending edits and files. Sync runs
  automatically while the app is open. To start it manually, choose **Sync
  now** from **More workspace options**.
  Note text saves locally after 1 second of inactivity. Automatic pushes
  wait for 10 seconds of typing inactivity, up to 60 seconds when online and
  not backing off after an error. Switching notes, leaving the window,
  reconnecting, and Sync now flush local drafts before pushing. Closing the
  tab checkpoints still-pending text for recovery if IndexedDB has not
  completed; Electron gives an in-progress flush a short grace period on quit.
  Signing out retains the account's local data but hides it until the next
  sign-in; sign-in expiry pauses sync, not local editing. Do not clear browser
  site data while you have pending changes. Browser storage quotas and eviction
  still apply even though Notes requests persistent storage.
- To test an **offline reload**, use `pnpm dev:offline` with PostgreSQL running,
  visit `http://127.0.0.1:3000`, and wait for the service worker and first sync.
  Vite's normal hot-reload server is not an offline app shell. In production the
  service worker precaches the built shell, not authenticated API responses.
- Drop files onto the editor, paste images, or use the attachment picker.
  Pending uploads remain on the device until sent. Pause, resume, cancel, and
  retry from the attachment card. The Attachments view links files back to notes.
  Downloads are on demand; only small image previews have an offline cache.

```sh
pnpm build
pnpm lint
pnpm test
docker build -f apps/api/Dockerfile -t notex-api .
```

Tests require a running PostgreSQL 16 instance. They create and drop a randomly
named database and never modify the application's database. They default to
the Compose instance; for a different test server, export `TEST_DATABASE_URL`
with a `CREATEDB` role and a maintenance database (typically `postgres`).

For the editor benchmark, run Vite on port 4178 and an isolated Chrome with
`--remote-debugging-port=9337`. Run
`CHECK_BUDGET=1 CHECK_LAYOUT=1 node scripts/editor-perf.mjs`. Set `PROFILE_PATH`
to save a CPU profile for Chrome DevTools. The fixture uses 20,000 words and
synthetic Apple Notes–style markup. The budgets are 16.7 ms p95 for keystroke
processing, 120 ms for plain paste, and 200 ms for rich paste.

| Variable            | Required   | Behavior                                                                                                                                                                    |
| ------------------- | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`      | Yes        | PostgreSQL connection URL. Use a migration-capable role that owns the application's database objects.                                                                       |
| `SESSION_SECRET`    | Yes        | At least 32 characters. Generate with `openssl rand -hex 32`; rotating it invalidates existing cookies.                                                                     |
| `ADMIN_EMAIL`       | First boot | Email for the only account; normalized to lowercase.                                                                                                                        |
| `ADMIN_PASSWORD`    | First boot | Password of 12–1024 characters; stored as an Argon2id hash.                                                                                                                 |
| `ATTACHMENTS_DIR`   | No         | `.note-attachments` in local development; `/data/attachments` in production. Holds completed content and in-progress uploads.                                               |
| `MAX_UPLOAD_BYTES`  | No         | `524288000` (500 MiB). Maximum file size; JSON requests have a separate 5 MiB limit.                                                                                        |
| `PORT`              | No         | `3000`. If overridden, update the proxy's upstream port.                                                                                                                    |
| `WEB_DIST_DIR`      | No         | Built web directory containing `index.html`. Absolute or relative to the repo root. Unset or empty disables web serving. The Docker image defaults to `/app/apps/web/dist`. |
| `NODE_ENV`          | No         | The image sets `production`, enabling secure cookies and binding to all container interfaces. Keep it set in production.                                                    |
| `POSTGRES_PASSWORD` | No         | Local Compose only. If changed from the development default, also update `DATABASE_URL` and `TEST_DATABASE_URL` as needed.                                                  |
| `TEST_DATABASE_URL` | No         | Test command only. Must be exported in the shell when overriding the default.                                                                                               |

## macOS desktop

The Mac app uses an inset title bar with native window controls and a translucent
sidebar. Browser and installed PWA windows keep opaque panes.

Use Node 22, the pinned pnpm version from the root `package.json`, and the
Xcode Command Line Tools. Local builds are ad-hoc signed, not notarized.
The app icon is the transparent notebook in `apps/desktop/icon/notebook.png`,
with no background. To change it, replace that file and run
`node scripts/icons.mjs`, which regenerates `icon.icns` (used for `mac.icon`)
and the favicon and PWA icons in `apps/web/public`. macOS 26 would draw the
`.icns` on a grey plate when the app is closed, so the local DMG build also
sets the notebook as the app's custom Finder icon; Finder and the Dock show
that as is, and the running app sets the same picture as its Dock icon. Signed
release builds can't carry the custom icon.

If macOS still shows the old icon after you install a new build, clear its
icon cache and restart the Dock and Finder:

```sh
touch /Applications/Note.app
/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f /Applications/Note.app
sudo rm -rf /Library/Caches/com.apple.iconservices.store
sudo find /private/var/folders/ -name com.apple.iconservices -exec rm -rf {} +
killall Dock Finder
```

Unpin and re-pin Note in the Dock if its tile still shows the old icon. A
restart clears anything that remains.

| Command                               | Result                                                                                                                                                                                       |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm dev:desktop`                    | Builds the Electron code, then launches Vite on loopback and opens Note. Reload the window after web edits; restart for main/preload changes.                                                |
| `pnpm build:desktop`                  | Builds the desktop code and bundled web UI.                                                                                                                                                  |
| `pnpm dist:desktop`                   | Builds one ad-hoc signed universal DMG (Intel and Apple Silicon) at `apps/desktop/dist/release/Note-<version>-universal.dmg` with its `.sha256`, then deletes older builds from that folder. |
| `node apps/desktop/scripts/smoke.mjs` | Exercises the packaged app headlessly with a temporary profile and loopback API fixture. Pass `--dev` to exercise `pnpm dev:desktop` instead.                                                |

1. Mount the DMG and drag **Note** into `/Applications`. To upgrade a
   lowercase installation, use `pnpm mac:install` with the new DMG in
   `apps/desktop/dist/release`, or quit and move the old app bundle out of
   `/Applications` before copying the new one.
2. For a build you made yourself or otherwise trust, remove its quarantine
   attribute if Gatekeeper blocks it:

   ```sh
   xattr -dr com.apple.quarantine /Applications/Note.app
   ```

3. Open Note and sign in while online. The sign-in screen shows the server
   and **Change…** sets another one. Builds start with `NOTE_SERVER` from the
   repository's `.env` (for example `NOTE_SERVER=https://notes.example.com`);
   without it, the sign-in screen asks for the server. The Android app reads
   the same setting. **Note > Settings…** (⌘,) opens the
   app's Settings, including the Mac app's shortcut, login item and menu bar
   options.

### Releasing the desktop app (ad-hoc signed)

Use macOS, Node 22, and an authenticated GitHub CLI (`gh auth login`). Prepare
releases from a clean `main` with the test database running (`pnpm db:up`).
These commands do not use Apple credentials, notarize the DMG, or
publish to the signed auto-update feed.

| Command                                          | Result                                                                                                                                                                                                                                                                                                                            |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm desktop:bump`                              | Bumps the desktop package by one patch. Use `pnpm desktop:bump -- minor`, `major`, or `x.y.z` to select another version. Commit the bump before running the release helper.                                                                                                                                                       |
| `pnpm desktop:release -- --bump patch --dry-run` | Runs read-only preflight and prints the plan; it does not run lint, tests, build, or packaging. Add `--push` to preview publication too.                                                                                                                                                                                          |
| `pnpm desktop:release -- --bump patch`           | Runs lint, tests, and build; then bumps, commits, builds the universal DMG with its `.sha256`, and tags the release locally. Omit `--bump` if the version was already bumped and committed.                                                                                                                                       |
| `pnpm desktop:release:patch`                     | After pushing your changes to `main`, run this to bump the patch version, build the universal DMG, push the release commit and tag, and publish the DMG and its checksum to GitHub. Equivalent to `pnpm desktop:release -- --bump patch --push`; `desktop:release:minor` and `desktop:release:major` do the same for those bumps. |
| `pnpm mac:build`                                 | Builds the universal DMG (`pnpm dist:desktop`), then installs it with `pnpm mac:install`.                                                                                                                                                                                                                                         |
| `pnpm mac:install`                               | Installs the existing DMG from `apps/desktop/dist/release` without building, replacing the app in `/Applications` without asking. Use it after a release.                                                                                                                                                                         |
| `pnpm android:check`                             | Checks an Android phone is connected over USB with debugging allowed.                                                                                                                                                                                                                                                             |
| `pnpm android:build`                             | Runs `pnpm android:check`, builds the APK (`pnpm dist:android`), then installs it with `pnpm android:install`.                                                                                                                                                                                                                    |
| `pnpm android:install`                           | Checks the phone, then installs the newest existing APK (release APK in `apps/desktop/dist/release` or the last debug APK) without building.                                                                                                                                                                                      |
| `pnpm devices:build`                             | Runs `pnpm android:build` (phone first), then `pnpm mac:build`.                                                                                                                                                                                                                                                                   |
| `pnpm devices:install`                           | Runs `pnpm android:install`, then `pnpm mac:install`. Install only, for after a release.                                                                                                                                                                                                                                          |

Every build that succeeds keeps only itself in `apps/desktop/dist/release`:
older DMGs, their `.sha256` and `.blockmap` files, and old `mac*` folders are
deleted. A failed build deletes nothing. Older versions stay on GitHub
Releases.

The app is ad-hoc signed (no developer account, hardened runtime off), so it
launches on Apple Silicon. `codesign --verify --deep` passes;
`--strict` reports the Finder metadata of the custom app icon, which keeps
macOS from drawing the icon on a grey plate.

If you already prepared a local release, use the exact push and `gh release
create` commands printed by the helper rather than rerunning it against the
same tag. If publishing fails after pushing, check for a draft in GitHub
before retrying; the helper will not overwrite a release or asset.

Build a new DMG for changes to `apps/web`, `apps/desktop`, or
`packages/shared` so Mac users get the bundled changes. An `apps/api`-only
deployment does not require a new DMG.

To update manually, download the new DMG and its `.sha256` from a trusted
release and run `shasum -a 256 -c Note-<version>-universal.dmg.sha256` in the
download directory (replace `<version>`). The same DMG runs on Intel and Apple
Silicon.
Follow the installation steps above.

**Rename and rollback:** Note keeps its existing profile at
`~/Library/Application Support/notex`. If prompted, sign in with the same
account and server to resume sync. Before opening browser storage after a
name or version change, Note saves `IndexedDB` and `Local Storage` to
`~/Library/Application Support/notex-backups/backup-*`. It keeps the latest
two copies and skips backup if those folders exceed 1 GB. Credentials and
caches are not copied. To roll back the rename, quit Note and reinstall
the previous DMG (source: local tag `pre-notex-rename`). Do not delete the
profile. Restore storage from a backup only while both versions are closed,
and preserve a copy of the current profile first: restoring an earlier
snapshot can discard edits made since the backup.

### Desktop updates

Signed release builds check for updates shortly after launch and hourly while
open. When a new build is downloaded, **Restart to update** saves pending note
edits to this Mac before installing and reopening Note. Existing local
builds need a one-time manual installation of a signed release with updates enabled.

**Production:** Coolify's Docker build deploys the website and API only. Once
configured, the [Mac desktop release workflow](.github/workflows/desktop-release.yml)
runs automatically on pushes to `main`, independently of Coolify. It builds
the same commit's UI into a signed, notarized Intel Mac app, adds the workflow
run number to the base version's patch, and publishes the DMG (for fresh
installs), the ZIP (for updates), and any blockmaps before switching
`latest-mac.yml` to the new version. A GitHub tag or source
release alone does not deliver updates.

1. Make a dedicated S3 bucket prefix available through a stable HTTPS URL
   (for example via CloudFront with a private S3 origin). Only the packaged Mac
   releases need to be readable without signing in. The HTTPS endpoint must
   support `GET`, `HEAD` and byte ranges, and must not cache `latest-mac.yml`
   (including cached errors for this path). Retain older downloads so an update
   already in progress can finish. Keep the feed URL and Apple signing team stable.
2. Set up a GitHub Actions environment named `desktop-production`, restricted to
   `main`. Configure these values there:

   | Variables                | Purpose                                                          |
   | ------------------------ | ---------------------------------------------------------------- |
   | `NOTEX_UPDATE_URL`       | HTTPS URL of the release directory, with a trailing `/`.         |
   | `NOTEX_UPDATE_S3_URI`    | Corresponding `s3://bucket/desktop/mac` destination.             |
   | `AWS_REGION`             | Region of the update bucket.                                     |
   | `NOTEX_SIGNING_IDENTITY` | Full `Developer ID Application: NAME (TEAMID)` certificate name. |
   | `APPLE_TEAM_ID`          | Apple Developer team ID of the certificate.                      |

   Set the GitHub secrets `CSC_LINK` (base64 `.p12` containing the Developer ID
   Application certificate and private key), `CSC_KEY_PASSWORD`, `APPLE_ID`,
   `APPLE_APP_SPECIFIC_PASSWORD`, `AWS_ACCESS_KEY_ID`, and `AWS_SECRET_ACCESS_KEY`.
   Scope the AWS credentials to reading/writing this release prefix
   (`s3:GetObject`, `s3:PutObject`), with `s3:ListBucket` so the first release can
   distinguish a missing manifest from a permission error. Do not grant the
   publisher access to the notes database or attachments.

3. Set the **repository-level** Actions variable `DESKTOP_RELEASE_ENABLED` to
   `true`. Run **Mac desktop release** on `main` and install the signed DMG it
   publishes. Push the next change to `main`, then open the installed copy and
   verify it downloads the newer version, prompts to restart, and reopens into
   the new build. Do not publish a second manifest manually alongside the workflow.

For local use, `pnpm dist:desktop` still builds an unsigned DMG that does not
check for updates. To build a signed release manually, import the Developer ID
Application certificate into the Mac's Keychain, set `NOTEX_SIGNING_IDENTITY`,
`NOTEX_UPDATE_URL`, `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, and `APPLE_TEAM_ID`
as above, and run `pnpm dist:desktop:release`.

The desktop app serves the bundled UI at `app://notex`, so it does not need
a service worker or the server to open saved notes. IndexedDB data is
separate from your browser and isolated by server and account. Cache Storage
is available; Chromium still requires HTTP(S) keys for `Cache.put`, so the
desktop shell is read directly from the bundle. As on the web, downloads are
on demand and only small image previews have an offline cache.

Electron's main process attaches the bearer token to sync, upload and download
requests; no desktop CORS configuration is needed. The token is saved as
`safeStorage` ciphertext under the app's data directory, encrypted with a
key held in the macOS Keychain. Sign-out warns about pending changes and
requires the server to be reachable to revoke the token. Pending local changes
remain for the next sign-in.

Use **Cmd+Option+N** for a quick note from another app. Preferences can
change or disable the shortcut, enable launch at login in the installed app,
and keep Note running in the menu bar when its window is closed. The tray
menu shows sync status, and a **!** Dock badge signals sync or authentication
errors.

**Manual updates:** check **Note → About Note** for the installed version.
Quit Note, mount the newer DMG, replace `/Applications/Note.app`, and
repeat the quarantine step if needed. Do not delete the app's Application
Support data or its Keychain entry. There is no auto-updater.

## API conventions

`GET /health` checks PostgreSQL readiness and is public. `POST /auth/login`
and `POST /auth/token` accept JSON `{ "email": "...", "password": "..." }` and
share a limit of five attempts per minute per IP. Login sets an HTTP-only,
SameSite Strict cookie; only loopback development uses a non-Secure cookie.
Token issuance returns `201` with `{ id, token, createdAt, expiresAt }`. The
opaque token lasts 365 days, is shown only once, and is stored only as a hash.
Use HTTPS and keep the token out of URLs and logs.

Protected routes accept either the session cookie or `Authorization: Bearer
<token>`. An explicitly supplied Authorization header takes precedence.
`GET /auth/tokens` lists active token metadata (never token values or hashes),
and `DELETE /auth/tokens/:id` revokes a token. `POST /auth/logout` invalidates
the credential used for that request.

| Resource      | Routes                                                                                                        |
| ------------- | ------------------------------------------------------------------------------------------------------------- |
| Sections      | `GET`/`POST /sections`; `PATCH`/`DELETE /sections/:id`; `PATCH /sections/:id/reorder`                         |
| Folders       | `GET`/`POST /folders`; `PATCH`/`DELETE /folders/:id`; `PATCH /folders/:id/move` and `/reorder`                |
| Notes         | `GET`/`POST /notes`; `GET`/`PATCH`/`DELETE /notes/:id`; `POST /notes/:id/restore`; `GET /notes/:id/backlinks` |
| Tags          | `GET`/`POST /tags`; `PATCH /tags/:id`; `PUT`/`DELETE /notes/:id/tags/:tagId`                                  |
| Smart folders | `GET`/`POST /smart-folders`; `GET`/`PATCH`/`DELETE /smart-folders/:id`; `GET /smart-folders/:id/notes`        |
| Search        | `GET /search?q=...`                                                                                           |
| Settings      | `GET`/`PUT /settings`, with `{ "data": { ... } }` for replacement                                             |
| Sync          | `GET /sync/pull?since=<cursor>&limit=<count>`; `POST /sync/push` with `{ "operations": [...] }`               |
| Attachments   | tus at `/uploads`; authenticated `GET /attachments/config` and `GET`/`HEAD /attachments/:id`                  |

- Clients supply UUIDs for creates. Reorder sets a record's integer `position`
  (ties sort by UUID). Folder moves take `parentId` and optional `sectionId`.
  Children inherit the parent's section; deleting a section keeps its subtree
  intact and unsectioned. Deleting a folder rehomes its direct children and
  notes to the parent (or no folder if it was a root).
- Note lists omit the full body, include a plain-text `preview` of up to 160
  characters, and accept `sectionId`, `folderId`, `tagId`,
  `pinned=true|false`, `deleted=true|false`, and `sort=edited|created|title`.
  Use the literal `null` for unsectioned or unfiled notes. `deleted=true` lists
  only trash. Note lists, search, backlinks, and smart-folder results accept
  `limit` (default 50, max 100) and `offset`. Smart-filter criteria are ANDed;
  the smart folder's section controls sidebar placement, not query scope.
  Search snippets use `[[...]]` markers and are **plain text**, not HTML.
- Note writes with `body` require an ISO timestamp `editedAt`. The server
  clamps future timestamps, hashes canonical JSON, and derives the title from
  the first text line. Identical bodies do not advance edit time; an older
  differing body does not replace the current note. For differing bodies
  with equal timestamps, the greater SHA-256 hash wins. A rejected body is
  recorded as a separate `superseded` revision with its edit time; the API
  returns the unchanged current note. Accepted saves still coalesce into
  30-second bursts. Both kinds share a 20-revision limit, pruned by oldest
  recorded revision first. Existing revisions have no recorded edit time.
- A `noteLink` node or mark uses `attrs.noteId`; ordinary `link` marks can
  use `notex://note/<uuid>`. Links may target notes not yet present. Only
  active notes appear in backlinks. Trash is purged after 30 days by
  maintenance running at startup and hourly. Purging retires the note's
  attachments; content shared by another attachment is retained.

Versions and a shared `serverSeq` advance transactionally on synced writes.
`serverSeq` is a decimal string in JSON. Writers take a transaction-level lock
before allocating sequence values so commits cannot overtake lower visible
cursors; gaps are normal. Pull returns `{ changes, nextCursor, hasMore }` with
full changed notes and their current tag membership, attachment metadata, and
purge tombstones. Start from `"0"` and persist each applied page with its cursor.
Push accepts at most 100 operations and keeps operation IDs for safe retries.
Use the same ID only when replaying the same operation. Device-local pane and
section UI state does not belong in synced settings.

Uploads use tus 1.0 and 8 MiB browser chunks. `Upload-Metadata` carries the
client-generated `attachmentId`, `noteId`, filename, and media type. The API
hashes completed files, deduplicates bytes by SHA-256, and expires incomplete
uploads after 24 hours of inactivity. Attachment downloads support byte ranges.
Validated raster images and PDFs can be viewed inline; SVG, HTML, and other
files download as attachments.

## Self-host on Coolify (fresh install)

`docker-compose.selfhost.yml` deploys a brand-new, empty Note with its own
Postgres, from the private image `ghcr.io/alvaro-escalante/note`. The image
holds no notes or settings; the database and attachments live in that stack's
own volumes.

**Publishing (owner).** The [Server image workflow](.github/workflows/server-image.yml)
builds the image for amd64 and arm64 on every `v*` release tag (or run it by
hand from the Actions tab) and tags it with the version and `latest`. Pushes
to `main` do not run it. Once, in the package's settings on GitHub
(**Packages > note > Package settings > Manage access**), add the friend's
GitHub account with **Read** access.

**Installing (friend).**

1. On GitHub, create a classic personal access token with only
   `read:packages`. On the Coolify server, run
   `docker login ghcr.io -u <github-user>` and paste the token.
2. In Coolify: **New Resource > Docker Compose Empty**, paste
   `docker-compose.selfhost.yml`.
3. Environment: set `ADMIN_EMAIL` and `ADMIN_PASSWORD` (12+ characters). They
   create the only account on first boot. Coolify generates the database
   password and the session secret. Optionally pin `NOTE_VERSION` (for example
   `1.5.0`); the default is `latest`.
4. Give the `note` service a domain (HTTPS through Coolify's proxy) and deploy.
   Open the domain and sign in.
5. Updating: redeploy in Coolify; it pulls the newest image and migrations run
   on start.
6. Mac app: install the DMG the owner sends you (Releases are private). On the sign-in screen, click
   **Change…** next to the server, enter `https://your-domain`, save, then
   sign in. The app follows the macOS language (English or Spanish).

Back up both volumes (`note_postgres`, `note_attachments`). The proxy notes
for uploads in the checklist below apply here too.

## Coolify deploy checklist

- [ ] Create a **PostgreSQL 16** resource on the private network; provision an
      application database and migration-capable credentials. Use the internal
      `DATABASE_URL`, not the local Compose URL or a public database port.
- [ ] Connect the private repo via a read-only deploy key or the Coolify GitHub
      App. Select the **Dockerfile** build pack, set **Base Directory** to `/`
      (repo root) and **Dockerfile Location** to `/apps/api/Dockerfile`. The root
      context is required for pnpm's lockfile and the shared package. The image
      builds and serves the web bundle alongside the API by default. The
      default image port is `3000`; use `/health` for health checks.
- [ ] Set `DATABASE_URL`, `SESSION_SECRET`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD`
      as runtime secrets; do not make them build arguments. Remove the bootstrap
      variables after the first successful boot if desired. Migrations run at
      every start and apply only pending changes.
- [ ] Mount persistent storage at `/data/attachments`. The container runs as
      `node` (UID/GID `1000`); ensure the mount is writable by that user.
- [ ] Configure the API domain and HTTPS through Coolify's reverse proxy.
      Do not publish the container port directly. Production trusts exactly the
      immediate proxy hop for login rate limiting, so ensure it sets/appends the
      real client address in `X-Forwarded-For`.
- [ ] Allow `POST`, `HEAD`, `PATCH`, `DELETE`, and `OPTIONS` on `/uploads` and
      preserve tus request and response headers. If the proxy imposes a body
      limit, set it above the 8 MiB chunk size (for example 10 MiB). Disable
      request buffering for uploads where supported. Allow at least five
      minutes for upload request/response timeouts on slow connections, and
      enough time for the final request to hash the completed file. The total
      per-file limit is set separately by `MAX_UPLOAD_BYTES`.
- [ ] Enable auto-deploy on pushes to the chosen branch using the GitHub App
      integration or a webhook with a secret.
- [ ] Schedule nightly `pg_dump` (prefer custom format, `pg_dump -Fc`) and
      a backup of the attachments volume. Store both encrypted off-host and
      periodically test restoring the database and volume together.
