# Project decisions (final, do not revisit)

## App icon
- The app icon is the transparent spiral notebook as it is now. No background,
  no plate, no redesign, no rounded square. Do not change it or ask about it.
- The Finder icon metadata on the bundle is intentional. Verify signing with
  `codesign --verify --deep` (never `--strict`) plus `lipo -archs`.

## Desktop builds
- Unsigned personal builds: ad-hoc signed only, no Apple Developer account,
  never enable the signed workflow or `dist:desktop:release`.
- One universal DMG (Note-<version>-universal.dmg). Keep only the latest build
  locally; GitHub Releases keep every version.
- Release with `pnpm desktop:release:patch|minor|major`. Do not rename or
  remove these scripts.

## Git commits
- I am the only author. Never add "Co-Authored-By" trailers, "Generated with
  Claude Code" lines or any other AI attribution to commits, tags, release
  notes or PR descriptions.
- Commit with the repository's configured git user only; never change git
  user.name or user.email.
- 
## Rules
- Never push, tag or release unless I explicitly ask.
- A commit is the end of the line. After committing, do nothing more: no build,
  DMG, install, release or launch unless I ask for that exact step.
- Keep the performance budgets and the local-first rule: nothing in the UI
  waits for the network, no heavy work in the keystroke path.
- Code must pass the IDE's SonarQube for IDE and WebStorm inspections with no
  new warnings. There is no Sonar CLI or config in the repo (the inspections
  run in WebStorm's Problems panel), so before committing run `pnpm lint` and
  `npx prettier --check` on touched files and follow the known rules:
  - CSS `font-family` ends in a generic family (`sans-serif`, `monospace`),
    even after a `var()` that already has one.
  - No unit on a zero length (`0`, not `0px`).
  - No selector split over lines (the inspector reports "Missing comma").
    When Prettier would wrap a long selector, nest it with `&` so each line
    fits; use `/* prettier-ignore */` only when nesting cannot.