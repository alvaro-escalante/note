# Local-first performance

## Baseline (0.4.4, `42eb3f8`)

Intel Core i9-9880H, macOS 26.7.1, installed x64 Electron app, isolated headless profile. Reproduce with Node 22:

```sh
node apps/desktop/scripts/smoke.mjs /Applications/Notex.app/Contents/MacOS/notex --profile
```

The fixture seeds 1,000 IndexedDB notes, including 20 rich large notes, using the editor's stored JSON representation. The harness sends real text input through Chrome DevTools Protocol and collects CPU samples and long-task observations. The typing timings span two animation frames and include refresh scheduling; they are not a direct physical paint measurement. Open timings include polling (up to roughly 100 ms) and, for the initial open, pending list loading.

| Scenario | Typing range (ms, 12 inputs) | Open/switch proxy (ms) |
| --- | ---: | ---: |
| Empty | 3.1–32.8 | 509 |
| One page | 13.6–38.3 | 125 |
| Large | 15.5–36.4 | 152 |
| Code and checklist | 11.3–74.8 | 271 |

No long-task entries were delivered in these typing windows; headless scheduling and the short runs limit this observation. The reported ~1 s per character did not reproduce. The initial production renderer entry was 1,542.57 kB (491.40 kB gzip). The installed bundle loaded the same hashed renderer asset as the production web build. Source `main.tsx` mounts without `StrictMode`; the harness did not independently obtain React's renderer mode from a DevTools hook. Independent Chrome run, paste, scrolling, creation/focus and cold-start milestones were not captured in this baseline.

CPU samples include `LocalProjection.listNotes`, and the code audit found:

- `LocalRepository.projection` loads every body and replays every queued operation for each read. `LocalProjection.linksTo` can traverse every body for backlinks. Queries triggered after draft saves repeat this work.
- The checklist `appendTransaction` walks the whole document on document changes, and the section-folding decoration plugin can rebuild decorations on edits.
- `NoteEditor` already defers document serialization and disables Tiptap transaction-driven React renders. It still subscribes to draft-object updates and can compare/hash documents when reconciling a remote body. `NoteFooter` labels the local debounce interval “Unsaved.”
