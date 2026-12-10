import { describe, expect, it } from 'vitest';
import notesEs from './releases.es.md?raw';
import notes from './releases.md?raw';
import { localized, parseReleases, startupAction } from './releases.js';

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

it('shows a release in Spanish where it has a translation', () => {
  const en = parseReleases(
    '## Note 1.1.0 · 2026-02-02\n\nNew\n\n- One\n\n## Note 1.0.0 · 2026-01-01\n\nOld\n\n- Zero\n',
  );
  const es = parseReleases('## Note 1.1.0 · 2026-02-03\n\nNuevo\n\n- Uno\n');
  expect(localized(en, es)).toEqual([
    {
      version: '1.1.0',
      date: '2026-02-02',
      headline: 'Nuevo',
      changes: ['Uno'],
    },
    en[1],
  ]);
});

it('has Spanish notes for every English release', () => {
  const es = parseReleases(notesEs).map((release) => release.version);
  expect(es).toEqual(parseReleases(notes).map((release) => release.version));
});
