import console from 'node:console';
import { lstatSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import {
  bumpVersion,
  command,
  desktopMain,
  manifest,
  nextVersion,
  readVersion,
  releaseDir,
  root,
} from './desktop-common.mjs';
import { sha256, universalDmg } from './desktop-dist.mjs';
import { androidApk } from './android-dist.mjs';
import {
  releaseNotes,
  releaseNotesEs,
  stampReleaseNotesFile,
} from './release-notes.mjs';

export const releaseOptions = (args) => {
  const options = { bump: undefined, push: false, dryRun: false };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--bump' && options.bump === undefined) {
      options.bump = args[++i];
      if (!options.bump || options.bump.startsWith('--'))
        throw new Error('--bump requires patch, minor, major or x.y.z.');
    } else if (arg === '--push' && !options.push) {
      options.push = true;
    } else if (arg === '--dry-run' && !options.dryRun) {
      options.dryRun = true;
    } else {
      throw new Error(`Unexpected or repeated argument: ${arg}`);
    }
  }
  return options;
};

const git = (args, options) => command('git', args, options);
const gh = (args, options) => command('gh', args, options);
const captured = { capture: true };

const githubRepo = (url) => {
  const match =
    /^(?:https:\/\/github\.com\/|ssh:\/\/git@github\.com\/|git@github\.com:)([a-z\d-]+\/[\w.-]+)$/i.exec(
      url,
    );
  if (!match) throw new Error('origin must point to a github.com repository.');
  return match[1].replace(/\.git$/i, '');
};

const assertNoRelease = (repo, tag, call = command) => {
  const { out } = call(
    'gh',
    [
      'api',
      '--hostname',
      'github.com',
      '--paginate',
      `repos/${repo}/releases`,
      '--jq',
      '.[].tag_name',
    ],
    captured,
  );
  if (out.split('\n').includes(tag))
    throw new Error(
      `A GitHub Release for ${tag} already exists (possibly a draft).`,
    );
};

export const preflight = (tag, push, call = command) => {
  const runGit = (args, options = captured) => call('git', args, options);
  if (
    runGit([
      '--no-optional-locks',
      'status',
      '--porcelain',
      '--untracked-files=all',
    ]).out
  )
    throw new Error(
      'The working tree must be clean (including untracked files).',
    );
  if (runGit(['branch', '--show-current']).out !== 'main')
    throw new Error('Desktop releases must be prepared on main.');
  call('gh', ['--version'], captured);
  try {
    call('gh', ['auth', 'status', '--hostname', 'github.com'], captured);
  } catch (error) {
    throw new Error(
      'Authenticate GitHub CLI first: gh auth login --hostname github.com.',
      { cause: error },
    );
  }
  const ref = `refs/tags/${tag}`;
  if (
    runGit(['show-ref', '--verify', '--quiet', ref], {
      ...captured,
      allowed: [0, 1],
    }).status === 0
  )
    throw new Error(
      `Tag ${tag} already exists locally. Use --bump to select a new version.`,
    );
  const repo = githubRepo(runGit(['remote', 'get-url', 'origin']).out);
  if (push) {
    const urls = runGit([
      'remote',
      'get-url',
      '--push',
      '--all',
      'origin',
    ]).out.split('\n');
    if (
      urls.length !== 1 ||
      githubRepo(urls[0]).toLowerCase() !== repo.toLowerCase()
    )
      throw new Error(
        'origin must have a single push URL for the same repository.',
      );
  }
  if (
    runGit(['ls-remote', '--exit-code', '--refs', 'origin', ref], {
      ...captured,
      allowed: [0, 2],
    }).status === 0
  )
    throw new Error(`Tag ${tag} already exists on origin.`);
  if (push) assertNoRelease(repo, tag, call);
  return repo;
};

const pushCommand = (tag) => {
  return [
    'push',
    '--atomic',
    '--no-follow-tags',
    'origin',
    'refs/heads/main:refs/heads/main',
    `refs/tags/${tag}:refs/tags/${tag}`,
  ];
};

const checks = ['lint', 'test', 'build'];

// One universal DMG runs on Intel and Apple Silicon, and one APK on Android,
// both with the same version. dist:desktop and dist:android write each
// .sha256 and remove older builds once the new one succeeds.
export const releasePackages = (version) => {
  return {
    dmgs: [join(releaseDir, universalDmg(version))],
    apks: [join(releaseDir, androidApk(version))],
    buildArgs: ['dist:desktop', '--publish', 'never'],
    androidArgs: ['dist:android'],
  };
};

const release = async (args) => {
  const { bump, push, dryRun } = releaseOptions(args);
  const current = readVersion();
  const version = bump === undefined ? current : nextVersion(current, bump);
  const tag = `v${version}`;
  const message = `chore(desktop): release ${tag}`;
  const { dmgs, apks, buildArgs, androidArgs } = releasePackages(version);
  const packages = [...dmgs, ...apks];
  const assets = packages.flatMap((file) => [file, `${file}.sha256`]);
  const commitArgs = ['commit', '--allow-empty', '-m', message];
  const repo = preflight(tag, push);
  const create = [
    'release',
    'create',
    tag,
    '--title',
    `Note ${version}`,
    '--repo',
    `github.com/${repo}`,
    '--verify-tag',
    '--generate-notes',
    ...assets,
  ];

  if (dryRun) {
    console.log(`Dry run for ${tag}; read-only preflight passed. Would:`);
    for (const check of checks) console.log(`  pnpm ${check}`);
    if (bump !== undefined)
      console.log(`  Bump ${manifest}: ${current} -> ${version}`);
    console.log(
      `  Rename "## Next" in ${releaseNotes} and ${releaseNotesEs} to "## Note ${version} · <today>"\n` +
        `  git add -- ${manifest} ${releaseNotes} ${releaseNotesEs}\n` +
        `  git commit --allow-empty -m "${message}"\n` +
        `  pnpm ${buildArgs.join(' ')}\n` +
        `  Verify the universal DMG (x86_64 + arm64, ad-hoc signed) and its .sha256, keep only this build in ${releaseDir}, and print path, size, and SHA-256\n` +
        `  pnpm ${androidArgs.join(' ')}\n` +
        `  Copy the Android APK to ${apks.join(', ')} with its .sha256, keeping only this APK\n` +
        `  git tag -a ${tag} <release-commit> -m "${message}"\n` +
        `  Verify that the tag, committed version, and DMG filename match`,
    );
    if (push) {
      console.log(
        `  git ${pushCommand(tag).join(' ')}\n  gh ${create.join(' ')}`,
      );
    } else {
      console.log(
        `  Stop locally; print this push command: git ${pushCommand(tag).join(' ')}`,
      );
    }
    return;
  }

  for (const asset of assets) {
    const output = join(root, asset);
    if (lstatSync(output, { throwIfNoEntry: false }))
      throw new Error(
        `Output already exists: ${output}. Move it aside before preparing this release.`,
      );
  }
  for (const check of checks) command('pnpm', [check]);
  // Make sure checks did not change tracked files that would get packaged.
  if (git(['status', '--porcelain', '--untracked-files=all'], captured).out)
    throw new Error(
      'Release checks changed the working tree; review before rerunning.',
    );
  if (bump !== undefined) bumpVersion(bump);
  // What's new: the notes under "## Next" become this release's.
  const stamped = stampReleaseNotesFile(version);
  if (!stamped.en)
    console.warn(
      `No notes under "## Next" in ${releaseNotes}; What's new will not show this release.`,
    );
  else if (!stamped.es)
    console.warn(
      `No notes under "## Next" in ${releaseNotesEs}; Spanish apps will show this release in English.`,
    );
  git(['add', '--', manifest, releaseNotes, releaseNotesEs]);
  git(commitArgs);
  const commit = git(['rev-parse', 'HEAD'], captured).out;
  command('pnpm', buildArgs);
  command('pnpm', androidArgs);
  const images = packages.map((file) => {
    const path = join(root, file);
    const info = lstatSync(path, { throwIfNoEntry: false });
    if (!info?.isFile() || !info.size)
      throw new Error(`Packaging did not produce the expected file: ${path}`);
    return { path, size: info.size };
  });
  for (const { path, size } of images) {
    const checksum = await sha256(path);
    const recorded = readFileSync(`${path}.sha256`, 'utf8');
    if (recorded !== `${checksum}  ${basename(path)}\n`)
      throw new Error(`The checksum file does not match ${path}.`);
    console.log(`${path}\nSize: ${size} bytes\nSHA-256: ${checksum}`);
  }

  const committedVersion = readVersion(
    git(['show', `${commit}:${manifest}`], captured).out,
  );
  if (readVersion() !== version || tag !== `v${committedVersion}`)
    throw new Error(
      'Release tag, desktop version, and DMG filename do not agree.',
    );
  if (git(['rev-parse', 'main'], captured).out !== commit)
    throw new Error('main changed during packaging; refusing to publish.');
  git(['tag', '-a', tag, commit, '-m', message]);

  if (!push) {
    console.log(
      `Prepared locally. To push main and ${tag}:\n  git ${pushCommand(tag).join(' ')}\n` +
        `To publish after pushing:\n  gh ${create.join(' ')}`,
    );
    return;
  }
  assertNoRelease(repo, tag);
  git(pushCommand(tag));
  // A concurrent publisher may have made a release since the preflight.
  assertNoRelease(repo, tag);
  gh(create);
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await desktopMain(release);
