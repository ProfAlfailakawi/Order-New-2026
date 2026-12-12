#!/usr/bin/env node
// Copies apple/LiveActivityKit from this repository (the source of truth) byte for byte into other repositories.
//   node scripts/sync-live-activity-kit.mjs <repo-root>...           copy, then verify each copy
//   node scripts/sync-live-activity-kit.mjs --check <repo-root>...   change nothing; exit 1 if a copy differs
// Each <repo-root> is a checkout (or a worktree) of another app's repository. Run it in a worktree on a branch, never in an
// owner clone. Extra files in the destination's kit folder are removed; `.build` is never copied.
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { manifestOf } from '../apple/LiveActivityKit/verify.mjs';

const here = dirname(fileURLToPath(import.meta.url));
export const SOURCE = resolve(here, '../apple/LiveActivityKit');
const KIT = 'apple/LiveActivityKit';
// Not in the manifest, but part of the folder.
const EXTRA = ['MANIFEST.sha256', '.gitignore'];

export function kitFiles(root) {
  return [...manifestOf(root).trim().split('\n').map((line) => line.split('  ')[1]), ...EXTRA.filter((f) => existsSync(join(root, f)))].sort();
}

function leftovers(dest, keep) {
  const out = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      if (name === '.build' || name === 'Package.resolved') continue;
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (!keep.has(relative(dest, path).split('\\').join('/'))) out.push(path);
    }
  };
  if (existsSync(dest)) walk(dest);
  return out;
}

/** Returns the list of problems (empty when `dest` is byte-identical to `source`). */
export function compare(source, dest) {
  const problems = [];
  const files = kitFiles(source);
  for (const f of files) {
    if (!existsSync(join(dest, f))) problems.push(`missing ${f}`);
    else if (!readFileSync(join(dest, f)).equals(readFileSync(join(source, f)))) problems.push(`differs ${f}`);
  }
  for (const extra of leftovers(dest, new Set(files))) problems.push(`extra ${relative(dest, extra)}`);
  return problems;
}

export function sync(source, destRepo) {
  const dest = join(destRepo, KIT);
  if (resolve(dest) === resolve(source)) throw new Error('the destination is the source');
  if (!existsSync(join(destRepo, '.git'))) throw new Error(`${destRepo} is not a git checkout`);
  const files = kitFiles(source);
  for (const f of files) {
    mkdirSync(dirname(join(dest, f)), { recursive: true });
    copyFileSync(join(source, f), join(dest, f));
  }
  for (const extra of leftovers(dest, new Set(files))) rmSync(extra);
  return compare(source, dest);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const check = args.includes('--check');
  const roots = args.filter((a) => !a.startsWith('--')).map((a) => resolve(a));
  if (roots.length === 0) {
    console.error('usage: node scripts/sync-live-activity-kit.mjs [--check] <repo-root>...');
    process.exit(2);
  }
  if (manifestOf(SOURCE) !== readFileSync(join(SOURCE, 'MANIFEST.sha256'), 'utf8')) {
    console.error('The source kit does not match its MANIFEST.sha256: run `node apple/LiveActivityKit/verify.mjs --write` first.');
    process.exit(1);
  }
  let bad = 0;
  for (const root of roots) {
    let problems;
    try {
      problems = check ? compare(SOURCE, join(root, KIT)) : sync(SOURCE, root);
    } catch (e) {
      problems = [String(e.message ?? e)];
    }
    console.log(`${problems.length ? 'FAIL' : 'ok  '} ${root}${problems.length ? '\n  ' + problems.join('\n  ') : ''}`);
    bad += problems.length ? 1 : 0;
  }
  process.exit(bad ? 1 : 0);
}
