import assert from 'node:assert/strict';
import console from 'node:console';
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  symlink,
  utimes,
  writeFile,
} from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { test } from 'node:test';
import { nextVersion, versionParts } from './desktop-common.mjs';
import { pruneOldBuilds } from './desktop-dist.mjs';
import { candidates, copyApp } from './desktop-install.mjs';
import {
  preflight,
  releaseOptions,
  releasePackages,
} from './desktop-release.mjs';
import { hasReleaseNotes, stampReleaseNotes } from './release-notes.mjs';

test(
  'replaces a lowercase Mac bundle, restoring it on interruption',
  {
    skip: process.platform !== 'darwin',
  },
  async (t) => {
    const root = await mkdtemp(
      join(
        process.env.NOTEX_INSTALL_TEST_TMPDIR ?? tmpdir(),
        'notex-install-test-',
      ),
    );
    t.after(() => rm(root, { recursive: true }));
    const destination = join(root, 'Applications');
    const incoming = join(root, 'incoming', 'Note.app');
    const original = join(destination, 'notex.app');
    const plist =
      '<plist version="1.0"><dict><key>CFBundleIdentifier</key><string>net.alvaro-naves.notex</string></dict></plist>';
    for (const app of [incoming, original]) {
      await mkdir(join(app, 'Contents'), { recursive: true });
      await writeFile(join(app, 'Contents', 'Info.plist'), plist);
    }
    await writeFile(join(original, 'old-marker'), '');
    await writeFile(join(incoming, 'new-marker'), '');
    const replacing = await candidates(destination);
    let check = 0;
    await assert.rejects(
      copyApp(incoming, destination, replacing, () => {
        if (++check === 2) throw new Error('test interruption');
      }),
      /test interruption/,
    );
    assert.deepEqual(await readdir(destination), ['notex.app']);
    assert.ok((await readdir(original)).includes('old-marker'));
    await copyApp(incoming, destination, replacing, () => {});
    assert.deepEqual(await readdir(destination), ['Note.app']);
    assert.deepEqual((await readdir(join(destination, 'Note.app'))).sort(), [
      'Contents',
      'new-marker',
    ]);
  },
);

test('computes desktop bumps and accepts non-decreasing explicit versions', () => {
  assert.equal(nextVersion('1.2.9'), '1.2.10');
  assert.equal(nextVersion('1.2.9', 'minor'), '1.3.0');
  assert.equal(nextVersion('1.2.9', 'major'), '2.0.0');
  assert.equal(nextVersion('1.2.9', '1.10.0'), '1.10.0');
  assert.equal(nextVersion('1.2.9', '1.2.9'), '1.2.9');
  assert.throws(() => nextVersion('1.2.9', '1.2.8'), /Cannot lower/);
});

test('rejects malformed or out-of-range version components', () => {
  for (const version of [
    'v1.2.3',
    '1.2',
    '1.02.3',
    '1.2.3-beta',
    '1.2.3\n',
    '-1.0.0',
    '9007199254740992.0.0',
    null,
  ])
    assert.throws(() => versionParts(version), /Expected a version/);
  assert.throws(
    () => nextVersion('1.2.9007199254740991'),
    /Expected a version/,
  );
});

test('release opts in to pushing and rejects ambiguous options', () => {
  assert.deepEqual(releaseOptions(['--bump', 'patch', '--dry-run']), {
    bump: 'patch',
    push: false,
    dryRun: true,
  });
  assert.equal(releaseOptions(['--push']).push, true);
  assert.throws(() => releaseOptions(['--bump', '--push']), /requires/);
  assert.throws(() => releaseOptions(['--push', '--push']), /repeated/);
});

test('release builds one universal DMG and one Android APK', () => {
  assert.deepEqual(releasePackages('1.2.3'), {
    dmgs: ['apps/desktop/dist/release/Note-1.2.3-universal.dmg'],
    apks: ['apps/desktop/dist/release/Note-1.2.3-android.apk'],
    buildArgs: ['dist:desktop', '--publish', 'never'],
    androidArgs: ['dist:android'],
  });
});

test('keeps only the newest build in the release folder', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'note-prune-test-'));
  t.after(() => rm(dir, { recursive: true }));
  const outside = await mkdtemp(join(tmpdir(), 'note-prune-outside-'));
  t.after(() => rm(outside, { recursive: true }));
  const files = [
    'Note-1.0.0-x64.dmg',
    'Note-1.0.0-x64.dmg.sha256',
    'Note-1.0.0-x64.dmg.blockmap',
    'Note-1.0.0-arm64.dmg',
    'Note-1.1.0-universal.dmg',
    'Note-1.1.0-universal.dmg.sha256',
    'Note-1.1.0-universal.dmg.blockmap',
    'builder-debug.yml',
  ];
  for (const name of files) await writeFile(join(dir, name), '');
  for (const name of ['mac', 'mac-arm64', 'mac-universal'])
    await mkdir(join(dir, name, 'Note.app'), { recursive: true });
  await writeFile(join(outside, 'keep'), '');
  await symlink(outside, join(dir, 'mac-linked'));
  assert.deepEqual(await pruneOldBuilds(dir, 'Note-1.1.0-universal.dmg'), [
    'Note-1.0.0-arm64.dmg',
    'Note-1.0.0-x64.dmg',
    'Note-1.0.0-x64.dmg.blockmap',
    'Note-1.0.0-x64.dmg.sha256',
    'mac',
    'mac-arm64',
  ]);
  assert.deepEqual((await readdir(dir)).sort(), [
    'Note-1.1.0-universal.dmg',
    'Note-1.1.0-universal.dmg.blockmap',
    'Note-1.1.0-universal.dmg.sha256',
    'builder-debug.yml',
    'mac-linked',
    'mac-universal',
  ]);
  assert.deepEqual(await readdir(outside), ['keep']);
});

const tag = 'v1.2.3';
const ref = `refs/tags/${tag}`;
const origin = 'https://github.com/example/notex.git';
const steps = [
  [
    'git --no-optional-locks status --porcelain --untracked-files=all',
    { out: '' },
  ],
  ['git branch --show-current', { out: 'main' }],
  ['gh --version', {}],
  ['gh auth status --hostname github.com', {}],
  [`git show-ref --verify --quiet ${ref}`, { status: 1 }],
  ['git remote get-url origin', { out: origin }],
  [`git ls-remote --exit-code --refs origin ${ref}`, { status: 2 }],
];

const commands = (expected) => {
  const pending = [...expected];
  return {
    run(program, args, { allowed = [0] } = {}) {
      const [cmd, result] = pending.shift() ?? [];
      assert.equal([program, ...args].join(' '), cmd);
      if (result instanceof Error) throw result;
      const status = result.status ?? 0;
      if (!allowed.includes(status))
        throw new Error(`${cmd} failed (${status})`);
      return { status, out: result.out ?? '' };
    },
    done() {
      assert.deepEqual(pending, []);
    },
  };
};

test('preflight performs only read operations before local release preparation', () => {
  const { run, done } = commands(steps);
  assert.equal(preflight(tag, false, run), 'example/notex');
  done();
});

test('preflight stops on dirty trees, wrong branches, failed auth, and occupied tags', () => {
  for (const [index, result, error] of [
    [0, { out: '?? untracked' }, /must be clean/],
    [1, { out: 'feature' }, /on main/],
    [2, new Error('gh is required'), /gh is required/],
    [3, new Error('no auth'), /Authenticate GitHub CLI/],
    [4, { status: 0 }, /already exists locally/],
    [6, { status: 0 }, /already exists on origin/],
    [6, { status: 128 }, /ls-remote.*failed/],
  ]) {
    const { run, done } = commands([
      ...steps.slice(0, index),
      [steps[index][0], result],
    ]);
    assert.throws(() => preflight(tag, false, run), error);
    done();
  }
});

test('push preflight refuses a different push repository or an existing draft', () => {
  const pushUrl = 'git remote get-url --push --all origin';
  const wrongRemote = commands([
    ...steps.slice(0, 6),
    [pushUrl, { out: 'git@github.com:example/other.git' }],
  ]);
  assert.throws(() => preflight(tag, true, wrongRemote.run), /same repository/);
  wrongRemote.done();
  const draft = commands([
    ...steps.slice(0, 6),
    [pushUrl, { out: 'git@github.com:example/notex.git' }],
    steps[6],
    [
      'gh api --hostname github.com --paginate repos/example/notex/releases --jq .[].tag_name',
      { out: `v1.2.2\n${tag}` },
    ],
  ]);
  assert.throws(
    () => preflight(tag, true, draft.run),
    /Release .* already exists/,
  );
  draft.done();
});

// The app icon is the transparent notebook with no background, open and closed.
test('keeps the transparent notebook as the app icon, open and closed', async () => {
  const root = join(import.meta.dirname, '..');
  const read = (path) => readFile(join(root, path));
  const notebook = await read('apps/desktop/icon/notebook.png');
  // Open: the running app sets this file as its Dock icon.
  assert.ok(notebook.equals(await read('apps/web/public/icon-512.png')));
  const main = (await read('apps/desktop/src/main.ts')).toString();
  assert.match(main, /join\(webRoot, 'icon-512\.png'\)/);
  assert.match(main, /^\s*app\.dock\?\.setIcon\(iconPath\);$/m);
  // Closed: the DMG build sets the same file as the custom Finder icon.
  const local = createRequire(import.meta.url)(
    '../apps/desktop/electron-local.cjs',
  );
  assert.equal(typeof local.afterSign, 'function');
  const hook = local.afterSign.toString();
  assert.match(hook, /set-finder-icon\.swift/);
  assert.match(hook, /'icon', 'notebook\.png'/);
});

test('checks for an Android phone before installing', async () => {
  const { adbPath, main, newestApk, phoneConnected } =
    await import('./android.mjs');
  assert.equal(
    adbPath({ ANDROID_HOME: '/sdk' }, '/home'),
    join('/sdk', 'platform-tools', 'adb'),
  );
  assert.equal(
    adbPath({}, '/home'),
    join('/home', 'Library/Android/sdk', 'platform-tools', 'adb'),
  );
  const calls = [];
  const phone = (state) => (adb, args) => {
    calls.push(args.join(' '));
    return args[1] === 'get-state'
      ? { status: state ? 0 : 1, stdout: state ? 'device\n' : '' }
      : { status: 0 };
  };
  const dir = await mkdtemp(join(tmpdir(), 'note-apk-'));
  const debug = join(dir, 'app-debug.apk');
  assert.equal(newestApk(dir, debug), undefined);
  await writeFile(debug, 'debug');
  await utimes(debug, 1, 1);
  assert.equal(newestApk(dir, debug), debug);
  const release = join(dir, 'Note-1.2.3-android.apk');
  await writeFile(release, 'release');
  assert.equal(newestApk(dir, debug), release);
  await rm(dir, { recursive: true });
  assert.equal(phoneConnected(phone(true), 'adb'), true);
  assert.equal(phoneConnected(phone(false), 'adb'), false);
  calls.length = 0;
  const error = console.error;
  console.error = () => {};
  try {
    assert.equal(main('install', phone(false), 'adb', 'x.apk'), 1);
    assert.deepEqual(calls, ['-d get-state']);
  } finally {
    console.error = error;
  }
  assert.equal(main('check', phone(true), 'adb'), 0);
  calls.length = 0;
  const log = console.log;
  console.log = () => {};
  try {
    assert.equal(main('install', phone(true), 'adb', 'x.apk'), 0);
  } finally {
    console.log = log;
  }
  assert.equal(calls[1], '-d install -r x.apk');
});

test('release stamps the Next notes with the version and date', () => {
  const text =
    "# What's new\n\n<!-- how to -->\n\n## Next\n\nHeadline\n\n- One\n\n## 1.0.0 · 2026-01-01\n\nOld\n\n- Zero\n";
  assert.equal(
    stampReleaseNotes(text, '1.1.0', '2026-02-02'),
    "# What's new\n\n<!-- how to -->\n\n## Next\n\n## Note 1.1.0 · 2026-02-02\n\nHeadline\n\n- One\n\n## 1.0.0 · 2026-01-01\n\nOld\n\n- Zero\n",
  );
  assert.equal(
    stampReleaseNotes(
      '## Next\n\n## 1.0.0 · 2026-01-01\n\n- Zero\n',
      '1.1.0',
      'x',
    ),
    undefined,
  );
  assert.equal(
    stampReleaseNotes('## Next\n\nLast\n- Only\n', '2.0.0', '2026-03-03'),
    '## Next\n\n## Note 2.0.0 · 2026-03-03\n\nLast\n- Only\n',
  );
});

test('a release needs notes, written or already stamped for its version', () => {
  assert.equal(hasReleaseNotes('## Next\n\n- One\n', '2.0.0'), true);
  assert.equal(hasReleaseNotes('## Next\n\n<!-- todo -->\n', '2.0.0'), false);
  const stamped = '## Next\n\n## Note 2.0.0 · 2026-03-03\n\n- One\n';
  assert.equal(hasReleaseNotes(stamped, '2.0.0'), true);
  assert.equal(hasReleaseNotes(stamped, '2.1.0'), false);
});
