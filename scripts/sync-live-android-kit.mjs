#!/usr/bin/env node
// The only editable copy lives in this repository. Copies are byte-identical.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { manifestOf } from '../google/android/LiveKit/verify.mjs';

const source = resolve(dirname(fileURLToPath(import.meta.url)), '../google/android/LiveKit');
const kit = 'google/android/LiveKit';
const expected = manifestOf(source);
if (readFileSync(join(source, 'MANIFEST.sha256'), 'utf8') !== expected) {
  throw new Error('Source manifest has drifted; run node google/android/LiveKit/verify.mjs --write');
}
const files = expected.trim().split('\n').map((line) => line.split('  ')[1]).concat('MANIFEST.sha256');
const check = process.argv.includes('--check');
const roots = process.argv.slice(2).filter((x) => x !== '--check').map((x) => resolve(x));
if (!roots.length) throw new Error('usage: node scripts/sync-live-android-kit.mjs [--check] <repo-root>...');
let failures = 0;
for (const root of roots) {
  try {
    if (!existsSync(join(root, '.git'))) throw new Error('not a checkout');
    const branch = execFileSync('git', ['-C', root, 'branch', '--show-current'], { encoding: 'utf8' }).trim();
    if (branch === 'main' || branch === 'master') throw new Error('destination is on main');
    const destination = join(root, kit);
    for (const part of [join(root, 'google'), join(root, 'google/android'), destination]) {
      if (existsSync(part) && lstatSync(part).isSymbolicLink()) throw new Error('symbolic link in destination path');
    }
    const existing = existsSync(destination) ? readdirSync(destination, { recursive: true, withFileTypes: true }) : [];
    if (existing.some((entry) => entry.isSymbolicLink())) throw new Error('symbolic link in destination kit');
    if (!check) {
      const dirty = execFileSync('git', ['-C', root, 'status', '--porcelain', '--', kit], { encoding: 'utf8' }).trim();
      if (dirty) throw new Error('uncommitted kit changes');
      for (const file of files) {
        const target = join(destination, file);
        mkdirSync(dirname(target), { recursive: true });
        copyFileSync(join(source, file), target);
      }
    }
    for (const file of files) {
      const target = join(destination, file);
      if (!existsSync(target) || !readFileSync(target).equals(readFileSync(join(source, file)))) {
        throw new Error(`missing or differing ${relative(root, target)}`);
      }
    }
    if (existsSync(destination) && manifestOf(destination) !== expected) throw new Error('extra or differing files');
    console.log(`ok ${root}`);
  } catch (error) {
    console.error(`FAIL ${root}: ${error.message}`);
    failures++;
  }
}
process.exitCode = failures ? 1 : 0;
