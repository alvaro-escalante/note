import { describe, expect, it } from 'vitest';
import notes from './releases.md?raw';
import { parseReleases, startupAction } from './releases.js';

describe('parseReleases', () => {
  it('reads versioned releases newest first and skips Next and comments', () => {
    const releases = parseReleases(`# What's new
<!-- ## 9.9.9 · 2026-01-01 not a release -->

## Next

Coming soon

- Unreleased

## Note 1.2.0 · 2026-02-03

Faster sync

- One
- Two that wraps
  onto a second line

## 1.1.0 - 2026-01-02

- Only a bullet
`);
    expect(releases).toEqual([
      {
        version: '1.2.0',
        date: '2026-02-03',
        headline: 'Faster sync',
        changes: ['One', 'Two that wraps onto a second line'],
      },
      {
        version: '1.1.0',
        date: '2026-01-02',
        headline: '',
        changes: ['Only a bullet'],
      },
    ]);
  });

  it('parses the bundled release notes', () => {
    const releases = parseReleases(notes);
    expect(releases.length).toBeGreaterThan(0);
    for (const release of releases) {
      expect(release.changes.length).toBeGreaterThan(0);
      expect(release.headline).not.toBe('');
    }
  });
});

describe('startupAction', () => {
  it('shows the newest release once per device', () => {
    expect(startupAction('1.2.0', '1.1.0', false)).toBe('show');
    expect(startupAction('1.2.0', '1.2.0', false)).toBe('none');
  });
  it('shows it to a device that used the app before What’s new', () => {
    expect(startupAction('1.2.0', null, false)).toBe('show');
  });
  it('only marks it on a fresh install', () => {
    expect(startupAction('1.2.0', null, true)).toBe('mark');
  });
  it('does nothing without release notes', () => {
    expect(startupAction(undefined, null, false)).toBe('none');
  });
});
