# notex

A single-user notes app with a React PWA, a TipTap editor, and CodeMirror syntax
highlighting. PostgreSQL backs the Fastify API. The desktop package is still a
placeholder; offline sync, attachments and uploads, Electron, and the Apple
Notes importer are not implemented.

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

- On a desktop, use the Sidebar and Note list buttons to hide either pane.
  Shortcuts use **Cmd** on macOS and **Ctrl** elsewhere: **Shift+N** for a
  new note, **K** for search, **Shift+B** for the sidebar, and **Shift+L** for
  the note list. Pane visibility and collapsed sections stay on the device.
- Type single backticks for inline code, or a triple-backtick fence (for
  example, ` ```ts `) followed by Space or Enter for a CodeMirror block.
  Type `>>` to link another note. Use Cmd/Ctrl-click to follow external links
  while editing.
- Saves are debounced and retried. Failed edits remain in memory across note
  navigation in the same tab, **not** across reloads or tab closes. The PWA
  caches the app shell only. Install from a production HTTPS origin or a
  localhost production build in a browser that supports PWA installation.
- The UI uses `NotesRepository` rather than the REST adapter directly. Phase 3
  can provide an IndexedDB-backed implementation at the same boundary.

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

| Variable            | Required   | Behavior                                                                                                                                                                    |
| ------------------- | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`      | Yes        | PostgreSQL connection URL. Use a migration-capable role that owns the application's database objects.                                                                       |
| `SESSION_SECRET`    | Yes        | At least 32 characters. Generate with `openssl rand -hex 32`; rotating it invalidates existing cookies.                                                                     |
| `ADMIN_EMAIL`       | First boot | Email for the only account; normalized to lowercase.                                                                                                                        |
| `ADMIN_PASSWORD`    | First boot | Password of 12–1024 characters; stored as an Argon2id hash.                                                                                                                 |
| `ATTACHMENTS_DIR`   | No         | `/data/attachments`. Reserved for filesystem storage in Phase 3.                                                                                                            |
| `MAX_UPLOAD_BYTES`  | No         | `524288000` (500 MiB). Reserved for Phase 3 uploads; Phase 1 JSON requests have a separate 5 MiB limit.                                                                     |
| `PORT`              | No         | `3000`. If overridden, update the proxy's upstream port.                                                                                                                    |
| `WEB_DIST_DIR`      | No         | Built web directory containing `index.html`. Absolute or relative to the repo root. Unset or empty disables web serving. The Docker image defaults to `/app/apps/web/dist`. |
| `NODE_ENV`          | No         | The image sets `production`, enabling secure cookies and binding to all container interfaces. Keep it set in production.                                                    |
| `POSTGRES_PASSWORD` | No         | Local Compose only. If changed from the development default, also update `DATABASE_URL` and `TEST_DATABASE_URL` as needed.                                                  |
| `TEST_DATABASE_URL` | No         | Test command only. Must be exported in the shell when overriding the default.                                                                                               |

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
  maintenance running at startup and hourly. Phase 3 must add coordinated
  cleanup before purging notes with attachment metadata; Phase 1 has no writer
  for those rows.

Versions and a shared `serverSeq` advance transactionally on synced writes.
`serverSeq` is a decimal string in JSON. Writers take a transaction-level lock
before allocating sequence values so commits cannot overtake lower visible
cursors; gaps are normal. A future pull can merge rows by `server_seq`, include
current tag membership when a note changes, derive links from note bodies,
and read `purged_notes` tombstones for permanent deletes. Device-local pane
and section UI state does not belong in synced settings.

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
- [ ] Enable auto-deploy on pushes to the chosen branch using the GitHub App
      integration or a webhook with a secret.
- [ ] Schedule nightly `pg_dump` (prefer custom format, `pg_dump -Fc`) and
      a backup of the attachments volume. Store both encrypted off-host and
      periodically test restoring the database and volume together.
