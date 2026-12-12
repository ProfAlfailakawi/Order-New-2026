import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { manifestOf } from '../../apple/LiveActivityKit/verify.mjs';

// LiveActivityKit is copied byte for byte into every app (apple/LiveActivityKit/README.md).
// The coordinator is iOS-only, so `swift test` on the Mac never compiles it: its ordering rules are pinned here.
describe('LiveActivityKit coordinator ordering', () => {
  const swift = fs.readFileSync('apple/LiveActivityKit/Sources/LiveKitCoordinator.swift', 'utf8');
  it('updates the card before registering a changed body, in one task', () => {
    const update = swift.slice(swift.indexOf('func update('), swift.indexOf('func end('));
    expect(update).toMatch(/Task \{[\s\S]*await activity\.update\(content\)[\s\S]*await register\(activity/);
    expect(update.match(/Task \{/g)).toHaveLength(1);
  });
  it('registers nothing for a card the app ended, and drops a queued removal only for the current registration', () => {
    expect(swift).toMatch(/guard !endedByApp\.contains\(id\), !token\.isEmpty/);
    expect(swift).toMatch(/if self\.startRegisteredBody == body, let removal/);
  });
});

describe('LiveActivityKit has not drifted', () => {
  it('matches its manifest: no edited, added or removed file', () => {
    expect(manifestOf('apple/LiveActivityKit')).toBe(fs.readFileSync('apple/LiveActivityKit/MANIFEST.sha256', 'utf8'));
  });
  it('names no app', () => {
    for (const line of fs.readFileSync('apple/LiveActivityKit/MANIFEST.sha256', 'utf8').trim().split('\n')) {
      const file = line.split('  ')[1];
      if (!file.endsWith('.swift')) continue;
      expect(fs.readFileSync(`apple/LiveActivityKit/${file}`, 'utf8'), file).not.toMatch(/Order(Live|Palette|Link|Config|Native)|alturath/);
    }
  });
});

// The calm charter (apple/LiveActivityKit/CALM.md): the rules are pure, and the settings page themes through the app.
describe('LiveActivityKit calm charter', () => {
  const read = (f: string) => fs.readFileSync(`apple/LiveActivityKit/Sources/${f}`, 'utf8');
  it('keeps the rule files free of ActivityKit and of the network', () => {
    for (const f of ['LiveKitCalm.swift', 'LiveKitCalmState.swift']) {
      expect(read(f), f).not.toMatch(/import (ActivityKit|WidgetKit|UIKit|AppKit)|URLSession/);
    }
  });
  it('builds the settings page from system colours and symbols only, with no logo or fixed colour', () => {
    const view = read('LiveKitControlCenter.swift');
    expect(view).not.toMatch(/Image\("|Image\(uiImage|UIImage|NSImage|Color\(|UIColor|NSColor|#colorLiteral|\.accentColor\(/);
    expect(view).toMatch(/foregroundStyle\(\.secondary\)/);
  });
  it('lets no app file adopt the new sources by accident: they are not in any Xcode project of this repository', () => {
    const pbx = fs.readFileSync('apple/ios/App/App.xcodeproj/project.pbxproj', 'utf8');
    expect(pbx).not.toMatch(/LiveKitCalm|LiveKitControlCenter/);
  });
});

describe('sync-live-activity-kit', () => {
  it('copies the kit byte for byte, removes strays, and --check sees a change', async () => {
    const { sync, compare, SOURCE } = await import('../../scripts/sync-live-activity-kit.mjs');
    const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'kit-sync-'));
    try {
      fs.mkdirSync(path.join(repo, '.git'));
      fs.mkdirSync(path.join(repo, 'apple/LiveActivityKit/Sources'), { recursive: true });
      fs.writeFileSync(path.join(repo, 'apple/LiveActivityKit/Sources/Old.swift'), 'stray');
      fs.writeFileSync(path.join(repo, 'apple/LiveActivityKit/Sources/LiveKitCore.swift'), 'edited');
      expect(compare(SOURCE, path.join(repo, 'apple/LiveActivityKit')).length).toBeGreaterThan(0);
      expect(sync(SOURCE, repo)).toEqual([]);
      const dest = path.join(repo, 'apple/LiveActivityKit');
      expect(compare(SOURCE, dest)).toEqual([]);
      expect(fs.existsSync(path.join(dest, 'Sources/Old.swift'))).toBe(false);
      expect(manifestOf(dest)).toBe(manifestOf('apple/LiveActivityKit'));
      expect(fs.readFileSync(path.join(dest, 'MANIFEST.sha256'), 'utf8')).toBe(fs.readFileSync('apple/LiveActivityKit/MANIFEST.sha256', 'utf8'));
      fs.appendFileSync(path.join(dest, 'README.md'), 'x');
      expect(compare(SOURCE, dest)).toEqual(['differs README.md']);
    } finally {
      fs.rmSync(repo, { recursive: true, force: true });
    }
  });
  it('refuses a folder that is not a git checkout and refuses to copy onto itself', async () => {
    const { sync, SOURCE } = await import('../../scripts/sync-live-activity-kit.mjs');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kit-sync-'));
    try {
      expect(() => sync(SOURCE, dir)).toThrow(/not a git checkout/);
      expect(() => sync(SOURCE, path.resolve(SOURCE, '../..'))).toThrow(/the destination is the source/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
