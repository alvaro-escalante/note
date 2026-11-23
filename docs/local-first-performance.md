# Local-first performance

## Baseline (0.4.4, `42eb3f8`)

Intel Core i9-9880H, macOS 26.7.1, installed x64 Electron app, isolated headless profile. Reproduce with Node 22:

```sh
node apps/desktop/scripts/smoke.mjs /Applications/Notex.app/Contents/MacOS/notex --profile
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

Initial JavaScript entry: 1,542.57 → 1,547.14 kB, or 491.40 → 492.97 kB gzip. Attachments view is lazy, but overall startup JavaScript did not shrink. Packaged restart scenarios (`--blocked` and `--hanging`) use a disposable profile and verify create/focus, edit, paste, switch, reload, process restart and reopen.

**Still open:** independent Chrome measurements and React renderer-mode evidence; measured create/focus, large paste, scroll and cold-start milestones; budget and render-count gates; full organization/search coverage under network faults. CodeMirror still mounts eagerly, and large paste parsing and ProseMirror serialization still run on the renderer. Local summaries, bodies and searchable text are separate, but local search still scans text and the projection still replays the durable outbox. Note creation still waits for the local transaction; saved attachments outside the image cache still depend on the server. Sync request parsing and applying pages still run in the renderer.

## Apple Silicon build

Run `pnpm dist:desktop:arm64` on macOS for a local ARM64 DMG in `apps/desktop/dist/release/`. This command does not sign, notarize, or publish. The existing signed-release command is unchanged.
