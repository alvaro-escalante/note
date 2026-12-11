import { spawnSync } from 'node:child_process';
import console from 'node:console';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import process from 'node:process';
import branding from '../apps/desktop/src/shared/branding.json' with { type: 'json' };

export const { APP_NAME } = branding;
export const root = resolve(import.meta.dirname, '..');
export const manifest = 'apps/desktop/package.json';
export const releaseDir = 'apps/desktop/dist/release';
export const dmgName = (version, arch) => `${APP_NAME}-${version}-${arch}.dmg`;

export const versionParts = (version) => {
  const parts =
    typeof version === 'string' &&
    version.trim() === version &&
    /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version) &&
    version.split('.').map(Number);
  if (!parts || !parts.every(Number.isSafeInteger))
    throw new Error(
      'Expected a version in x.y.z form (non-negative integers).',
    );
  return parts;
};

export const nextVersion = (current, bump = 'patch') => {
  const previous = versionParts(current);
  const index = ['major', 'minor', 'patch'].indexOf(bump);
  const next =
    index < 0
      ? bump
      : previous
          .map((part, i) => {
            if (i < index) return part;
            return i === index ? part + 1 : 0;
          })
          .join('.');
  for (const [i, part] of versionParts(next).entries()) {
    if (part > previous[i]) break;
    if (part < previous[i])
      throw new Error(
        `Cannot lower the desktop version from ${current} to ${next}.`,
      );
  }
  return next;
};

export const readVersion = (
  json = readFileSync(resolve(root, manifest), 'utf8'),
) => {
  const { version } = JSON.parse(json);
  versionParts(version);
  return version;
};

export const bumpVersion = (bump) => {
  const path = resolve(root, manifest);
  const json = readFileSync(path, 'utf8');
  const current = readVersion(json);
  const next = nextVersion(current, bump);
  if (next !== current) {
    const updated = json.replace(
      /^([ \t]+"version"[ \t]*:[ \t]*)"[0-9.]+"/m,
      `$1"${next}"`,
    );
    if (readVersion(updated) !== next)
      throw new Error(`Could not update version in ${manifest}.`);
    writeFileSync(path, updated);
  }
  console.log(`Desktop version: ${current} -> ${next}`);
};

export const command = (
  program,
  args,
  { capture = false, allowed = [0] } = {},
) => {
  const result = spawnSync(program, args, {
    cwd: root,
    encoding: 'utf8',
    env: {
      ...process.env,
      GH_NO_UPDATE_NOTIFIER: '1',
      GH_NO_EXTENSION_UPDATE_NOTIFIER: '1',
    },
    stdio: ['inherit', capture ? 'pipe' : 'inherit', 'inherit'],
  });
  if (result.error) {
    if (result.error.code === 'ENOENT')
      throw new Error(`${program} is required but was not found on PATH.`);
    throw result.error;
  }
  if (!allowed.includes(result.status)) {
    const reason = result.signal ?? `exit ${result.status}`;
    throw new Error(`${program} ${args.join(' ')} failed (${reason}).`);
  }
  return { status: result.status, out: result.stdout?.trim() ?? '' };
};

export const desktopMain = async (run) => {
  try {
    if (process.platform !== 'darwin')
      throw new Error('Desktop release helpers require macOS.');
    const args = process.argv.slice(2);
    await run(args[0] === '--' ? args.slice(1) : args);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
};
