# Local-first performance

## Baseline (0.4.4, `42eb3f8`)

Intel Core i9-9880H, macOS 26.7.1, installed x64 Electron app, isolated headless profile. Reproduce with Node 22:

```sh
node apps/desktop/scripts/smoke.mjs /Applications/Note.app/Contents/MacOS/Note --profile
```

The fixture seeds 1,000 IndexedDB notes, including 20 rich large notes, using the editor's stored JSON representation. The harness sends real text input through Chrome DevTools Protocol and collects CPU samples and long-task observations. The typing timings span two animation frames and include refresh scheduling; they are not a direct physical paint measurement. Open timings include polling (up to roughly 100 ms) and, for the initial open, pending list loading.

| Scenario           | Typing range (ms, 12 inputs) | Open/switch proxy (ms) |
| ------------------ | ---------------------------: | ---------------------: |
| Empty              |                     3.1–32.8 |                    509 |
| One page           |                    10.7–38.3 |                    125 |
| Large              |                    15.5–36.4 |                    152 |
| Code and checklist |                    11.3–74.8 |                    271 |

No long-task entries were delivered in these typing windows; headless scheduling and the short runs limit this observation. The reported ~1 s per character did not reproduce. The initial production renderer entry was 1,542.57 kB (491.40 kB gzip). The installed bundle loaded the same hashed renderer asset as the production web build. Source `main.tsx` mounts without `StrictMode`; the harness did not independently obtain React's renderer mode from a DevTools hook. Independent Chrome run, paste, scrolling, creation/focus and cold-start milestones were not captured in this baseline.

CPU samples include `LocalProjection.listNotes`, and the code audit found:

- `LocalRepository.projection` loads every body and replays every queued operation for each read. `LocalProjection.linksTo` can traverse every body for backlinks. Queries triggered after draft saves repeat this work.
- The checklist `appendTransaction` walks the whole document on document changes, and the section-folding decoration plugin can rebuild decorations on edits.
- `NoteEditor` already defers document serialization and disables Tiptap transaction-driven React renders. It still subscribes to draft-object updates and can compare/hash documents when reconciling a remote body. `NoteFooter` labels the local debounce interval “Unsaved.”

## After the changes

The same Intel CDP harness (one run per build, 12 inputs per scenario) showed shorter open/switch times. The code/checklist typing sample regressed in the worst case; this benchmark does not establish that the typing budgets are met.

| Scenario           | Typing range before → after (ms) | Open/switch proxy before → after (ms) |
| ------------------ | -------------------------------: | ------------------------------------: |
| Empty              |              3.1–32.8 → 3.8–31.9 |                             509 → 112 |
| One page           |             10.7–38.3 → 3.1–31.4 |                             125 → 115 |
| Large              |             15.5–36.4 → 4.1–33.1 |                             152 → 118 |
| Code and checklist |            11.3–74.8 → 1.8–151.9 |                             271 → 122 |

Initial JavaScript entry: 1,542.57 → 1,547.14 kB, or 491.40 → 492.97 kB gzip. Attachments view is lazy, but overall startup JavaScript did not shrink. Packaged restart scenarios (`--blocked` and `--hanging`) use a disposable profile and verify create/focus, edit, paste, switch, reload, process restart, reopen, body-text search, pin, create a folder, move a note, create and apply a tag, and delete into Recently Deleted. These runs block or stall the loopback API fixture, not all network access on the host.

A React Profiler regression test checks that successive ordinary inline edits produce no React commits within the mounted editor subtree. It is not a keystroke latency benchmark. Sync now parses responses and commits pulled pages and push acknowledgments in a dedicated worker when supported. Only receipt IDs and control metadata return to the renderer; it still handles scheduling, outbox batch selection, and attachment uploads. The packaged Intel smoke test passed sign-in, note sync, tus routing, attachment fetch, offline reload, and logout with this setup.

Offscreen code blocks render a plain-text preview and mount CodeMirror when they enter the viewport or receive focus or selection. The editor test covers both intersection and selection activation, including the caret offset.

A follow-up Intel run after the worker and lazy mounts recorded React DOM 19.2.9 with `bundleType: 0` (production) using a hook injected before the renderer's scripts. First paint was 32 ms and first contentful paint was 48 ms **from a seeded page reload**, not from app launch.

| Scenario           | Follow-up typing range (ms) | Follow-up open/switch proxy (ms) |
| ------------------ | --------------------------: | -------------------------------: |
| Empty              |                    2.4–30.5 |                            112.4 |
| One page           |                    2.6–32.8 |                            117.4 |
| Large              |                    4.0–32.3 |                            121.7 |
| Code and checklist |                   12.0–31.8 |                            145.2 |

No long-task entries were delivered in the follow-up typing windows. The code/checklist spike was not reproduced in this run. These short runs and timing proxies do not establish the budgets.

The v3 migration adds a compact projection of pending operations without changing their original, retryable payloads. List reads no longer clone queued bodies, individual note reads and writes only load the target note's full payloads, and pending-note checks use an index.

The v4 migration indexes existing link targets. Backlink lookups use matching note IDs and compact queued changes, without loading saved text or note bodies.

New local notes appear in the list and open in the editor before the IndexedDB commit. A regression test delays creation and verifies that edits made and flushed during that interval are persisted after creation without replacing the editor DOM.

Small attachments are cached on preview or download in the profile's IndexedDB, including on Electron's `app://` origin. The cache admits up to 2 MiB per file, retains at most 20 MiB or 32 entries, and evicts least-recently accessed entries first. Large attachments show a download link instead of fetching a preview automatically. Uncached downloads still require the server.

Full-text search reads IndexedDB and builds a bounded positional token cache in a dedicated worker. The worker returns paginated matches and snippets; it still walks the local search projection on each query. Smart-folder text filters still run on the renderer.

### Latest packaged Intel run

At `03da73c`, blocked and nonresponding API smoke runs passed with an assertion that the search worker returned the body-text match. In a separate connected run, React again registered as production; the seeded reload reached first paint at 36 ms and FCP at 64 ms. The production web entry is now 1,554.86 kB (495.70 kB gzip), up from 1,542.57 kB (491.40 kB gzip) at baseline.

| Scenario           | Typing range (ms, 12 inputs) | Open/switch proxy (ms) |
| ------------------ | ---------------------------: | ---------------------: |
| Empty              |                    10.2–34.1 |                  118.7 |
| One page           |                     9.8–35.8 |                  116.0 |
| Large              |                     4.1–31.6 |                  126.2 |
| Code and checklist |                     2.6–33.0 |                  142.5 |

No long-task entries were delivered in the typing windows. Creation took 54.0 ms from click to an animation frame with the new editor focused, above the 50 ms target in this run. A 416,024-byte synthetic rich HTML paste took 271.7 ms inside the paste dispatch and 272.5 ms to the first frame callback with the inserted content. Jumping to the bottom of the virtual list took 14.7 ms to the first frame callback with updated rows; 20 rows were mounted. There are no comparable baseline measurements for these three actions. These are single-run frame and DOM observations, not physical paint measurements or latency gates.

After moving new-note focus into the editor's layout effect rather than handing it to Tiptap's deferred focus command, the same connected creation probe measured 29.6 ms. The delayed-create regression also verifies focus before the local write completes.

At `131163a`, clipboard cleanup reduced DOM mutations in `sanitizePasteDOM`. A regression covers large rich paste and single-step undo. In a connected Intel run, the same 416,024-byte paste took 256.9 ms inside dispatch and 257.5 ms to the first frame callback with the inserted content. This single run still shows a visible stall. Creation reached a focused new editor at 28.5 ms. An experimental animation-frame probe measured open/switch at 81.7 ms (empty), 47.6 ms (one page), 71.0 ms (20k words), and 56.5 ms (code/checklist); these are not comparable to the earlier polling measurements. The packaged functional smoke passed with the fixture API connected, blocked, and nonresponding.

The web shell now loads the editor separately when a note opens. The production entry is about 641 kB (200 kB gzip), down from 1,555 kB (496 kB gzip); the separate editor chunk is about 907 kB (295 kB gzip) and is precached by the PWA for offline use. This reduces the initial shell payload, not the total bytes needed to edit a note.

Keep Tiptap initialization deferred until React commits the lazy editor. Creating it during render can leave the view unavailable on the first note open in a production build. The packaged `--profile` and `--blocked` smoke scenarios exercise opening an existing note and focusing a new note, respectively.

**Still open:** an independent Chrome production web run, a cold-start timeline, and paint-based latency gates in all network modes, including first-note focus with the editor split. Large paste parsing and ProseMirror serialization still run on the renderer, and list projections still replay compact pending operations. The blocked and nonresponding smoke results verify functionality, not latency.

## Apple Silicon build

Run `pnpm dist:desktop` on macOS for a local universal (x86_64 + arm64) DMG in `apps/desktop/dist/release/`. This command signs the app ad hoc but does not notarize or publish it. (The ARM64-only `dist:desktop:arm64` command below has been replaced by it.)

The local `notex-0.4.4-arm64.dmg` built from `131163a` passed disk-image checksum verification, and its app executable was identified as ARM64. SHA-256: `42297301fa0e577ae93bb53929091f37b608face1a2f066c285c322508e684e5`. It was not run on Apple Silicon hardware.
