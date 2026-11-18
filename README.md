# notex

A single-user notes app. Phase 1 provides the PostgreSQL-backed API and shared
contracts. `apps/web` is a React/Vite placeholder and `apps/desktop` is a package
placeholder. This phase does not include an editor, offline sync, uploads, or
an Electron runtime.

## Local development

Use Node 22 (`nvm use`) and Corepack (`corepack enable`), or install the pnpm
version pinned in `package.json`. Docker Compose is for local PostgreSQL only.

```sh
cp .env.example .env
openssl rand -hex 32  # Use as SESSION_SECRET in .env
# Set ADMIN_EMAIL and a unique ADMIN_PASSWORD (at least 12 characters) in .env.
pnpm install
docker compose up -d
pnpm dev
curl http://127.0.0.1:3000/health
```

The API binds to loopback in development. It retries while PostgreSQL starts,
runs migrations, and only creates the admin if no user exists. Changing the
bootstrap variables later does not change the account. The API uses the root
`.env` locally; process variables take precedence. `pnpm dev` starts the API
only; after it builds the shared package, `pnpm --filter @notex/web dev` can
serve the separate placeholder.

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

| Variable            | Required   | Behavior                                                                                                                   |
| ------------------- | ---------- | -------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`      | Yes        | PostgreSQL connection URL. Use a migration-capable role that owns the application's database objects.                      |
| `SESSION_SECRET`    | Yes        | At least 32 characters. Generate with `openssl rand -hex 32`; rotating it invalidates existing cookies.                    |
| `ADMIN_EMAIL`       | First boot | Email for the only account; normalized to lowercase.                                                                       |
| `ADMIN_PASSWORD`    | First boot | Password of 12–1024 characters; stored as an Argon2id hash.                                                                |
| `ATTACHMENTS_DIR`   | No         | `/data/attachments`. Reserved for filesystem storage in Phase 3.                                                           |
| `MAX_UPLOAD_BYTES`  | No         | `524288000` (500 MiB). Reserved for Phase 3 uploads; Phase 1 JSON requests have a separate 5 MiB limit.                    |
| `PORT`              | No         | `3000`. If overridden, update the proxy's upstream port.                                                                   |
| `NODE_ENV`          | No         | The image sets `production`, enabling secure cookies and binding to all container interfaces. Keep it set in production.   |
| `POSTGRES_PASSWORD` | No         | Local Compose only. If changed from the development default, also update `DATABASE_URL` and `TEST_DATABASE_URL` as needed. |
| `TEST_DATABASE_URL` | No         | Test command only. Must be exported in the shell when overriding the default.                                              |

## API conventions

`GET /health` checks PostgreSQL readiness and is public. `POST /auth/login`
accepts JSON `{ "email": "...", "password": "..." }` (five attempts per minute
per IP). Send the session cookie on all other routes, including `GET /me` and
`POST /auth/logout`. Cookies are HTTP-only and SameSite Strict; only loopback
development uses a non-Secure cookie. Plan for a same-origin frontend.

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
- Note lists omit the full body and accept `sectionId`, `folderId`, `tagId`,
  `pinned=true|false`, `deleted=true|false`, and `sort=edited|created|title`.
  Use the literal `null` for unsectioned or unfiled notes. `deleted=true` lists
  only trash. Note lists, search, backlinks, and smart-folder results accept
  `limit` (default 50, max 100) and `offset`. Smart-filter criteria are ANDed;
  the smart folder's section controls sidebar placement, not query scope.
  Search snippets use `[[...]]` markers and are **plain text**, not HTML.
- Note writes with `body` require an ISO timestamp `editedAt`. The server
  clamps future timestamps, hashes canonical JSON, and derives the title from
  the first text line. Identical bodies do not advance edit time; an older
  differing body is ignored and the current note returned. For differing
  bodies with equal timestamps, the greater SHA-256 hash wins. Accepted
  saves snapshot the latest body in each 30-second burst, retaining 20 bursts.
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
      context is required for pnpm's lockfile and the shared package. The default
      image port is `3000`; use `/health` for health checks.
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
