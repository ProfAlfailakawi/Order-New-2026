import { afterEach, describe, expect, it } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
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
    // Comments are removed first so a word in a comment cannot hide or trigger a match.
    const view = read('LiveKitControlCenter.swift').replace(/\/\/.*$/gm, '');
    expect(view).not.toMatch(/\bColor\b|\bUIColor\b|\bNSColor\b|#colorLiteral|UIImage|NSImage|Image\((?!systemName:)/);
    expect(view).not.toMatch(/\.(red|blue|green|orange|yellow|purple|pink|black|white|gray|brown|indigo|teal|mint|cyan)\b/);
    expect(view).toMatch(/foregroundStyle\(\.secondary\)/);
  });
  // The app's one page is «شاشة القفل» (LiveKitScreenPage). The older control-centre form stays unmounted: the project
  // compiles its file only for the model the screen page takes.
  it('mounts no second settings form: no app source shows the control centre view', () => {
    const found: string[] = [];
    const walk = (dir: string) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory() && !['node_modules', 'Pods', '.build', 'DerivedData'].includes(e.name)) walk(p);
        else if (e.isFile() && e.name.endsWith('.swift') && !p.includes('LiveActivityKit') && !p.includes('NativeTests')) found.push(p);
      }
    };
    walk('apple');
    expect(found.length).toBeGreaterThan(0);
    for (const f of found) expect(fs.readFileSync(f, 'utf8'), f).not.toMatch(/LiveControlCenterView/);
  });
});

describe('sync-live-activity-kit', () => {
  const git = (cwd: string, ...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, stdio: 'pipe' });
  const makeRepo = (branch = 'feature') => {
    const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'kit-sync-'));
    git(repo, 'init', '-q', '-b', branch);
    fs.writeFileSync(path.join(repo, 'README'), 'x');
    git(repo, 'add', '.');
    git(repo, 'commit', '-q', '-m', 'init');
    return repo;
  };
  const commitAll = (repo: string) => {
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'more');
  };
  const kit = (repo: string) => path.join(repo, 'apple/LiveActivityKit');
  const load = () => import('../../scripts/sync-live-activity-kit.mjs');
  const cleanup: string[] = [];
  const tmp = (repo: string) => (cleanup.push(repo), repo);
  afterEach(() => {
    for (const d of cleanup.splice(0)) fs.rmSync(d, { recursive: true, force: true });
  });

  it('copies the kit byte for byte, removes strays and emptied folders, and compare sees a change', async () => {
    const { sync, compare, SOURCE } = await load();
    const repo = tmp(makeRepo());
    fs.mkdirSync(path.join(kit(repo), 'Sources/Gone/Deeper'), { recursive: true });
    fs.writeFileSync(path.join(kit(repo), 'Sources/Gone/Deeper/Old.swift'), 'stray');
    fs.writeFileSync(path.join(kit(repo), 'Sources/LiveKitCore.swift'), 'edited');
    commitAll(repo);
    expect(compare(SOURCE, kit(repo)).length).toBeGreaterThan(0);
    expect(sync(SOURCE, repo)).toEqual([]);
    expect(compare(SOURCE, kit(repo))).toEqual([]);
    expect(fs.existsSync(path.join(kit(repo), 'Sources/Gone'))).toBe(false);
    expect(manifestOf(kit(repo))).toBe(manifestOf('apple/LiveActivityKit'));
    expect(fs.readFileSync(path.join(kit(repo), 'MANIFEST.sha256'), 'utf8')).toBe(fs.readFileSync('apple/LiveActivityKit/MANIFEST.sha256', 'utf8'));
    fs.appendFileSync(path.join(kit(repo), 'README.md'), 'x');
    expect(compare(SOURCE, kit(repo))).toEqual(['differs README.md']);
  });

  it('never follows a symbolic link: a linked folder inside the kit is removed, what it points to survives', async () => {
    const { sync, compare, SOURCE } = await load();
    const repo = tmp(makeRepo());
    const outside = tmp(fs.mkdtempSync(path.join(os.tmpdir(), 'kit-outside-')));
    fs.writeFileSync(path.join(outside, 'precious.txt'), 'keep');
    fs.writeFileSync(path.join(outside, 'LiveKitCore.swift'), 'outside file');
    fs.mkdirSync(path.join(kit(repo), 'Sources'), { recursive: true });
    fs.symlinkSync(outside, path.join(kit(repo), 'Sources/dirlink'));
    fs.symlinkSync(path.join(outside, 'LiveKitCore.swift'), path.join(kit(repo), 'Sources/LiveKitCore.swift'));
    commitAll(repo);
    expect(compare(SOURCE, kit(repo))).toContain('extra Sources/dirlink');
    expect(fs.readFileSync(path.join(outside, 'precious.txt'), 'utf8')).toBe('keep');
    expect(sync(SOURCE, repo)).toEqual([]);
    expect(fs.readFileSync(path.join(outside, 'precious.txt'), 'utf8')).toBe('keep');
    expect(fs.readFileSync(path.join(outside, 'LiveKitCore.swift'), 'utf8')).toBe('outside file');
    expect(fs.lstatSync(path.join(kit(repo), 'Sources/dirlink', '..')).isDirectory()).toBe(true);
    expect(fs.existsSync(path.join(kit(repo), 'Sources/dirlink'))).toBe(false);
    expect(fs.lstatSync(path.join(kit(repo), 'Sources/LiveKitCore.swift')).isSymbolicLink()).toBe(false);
  });

  it('writes nothing through a linked sub-folder that the kit itself needs', async () => {
    const { sync, SOURCE } = await load();
    const repo = tmp(makeRepo());
    const outside = tmp(fs.mkdtempSync(path.join(os.tmpdir(), 'kit-outside-')));
    fs.mkdirSync(path.join(kit(repo)), { recursive: true });
    fs.symlinkSync(outside, path.join(kit(repo), 'Sources'));
    commitAll(repo);
    expect(sync(SOURCE, repo)).toEqual([]);
    expect(fs.readdirSync(outside)).toEqual([]);
    expect(fs.lstatSync(path.join(kit(repo), 'Sources')).isDirectory()).toBe(true);
  });

  it('refuses a kit folder or parent that is a symbolic link, or a repository that is not a git checkout', async () => {
    const { sync, SOURCE } = await load();
    const outside = tmp(fs.mkdtempSync(path.join(os.tmpdir(), 'kit-outside-')));
    fs.writeFileSync(path.join(outside, 'precious.txt'), 'keep');
    const a = tmp(makeRepo());
    fs.mkdirSync(path.join(a, 'apple'));
    fs.symlinkSync(outside, path.join(a, 'apple/LiveActivityKit'));
    commitAll(a);
    expect(() => sync(SOURCE, a)).toThrow(/symbolic link/);
    const b = tmp(makeRepo());
    fs.symlinkSync(outside, path.join(b, 'apple'));
    commitAll(b);
    expect(() => sync(SOURCE, b)).toThrow(/symbolic link/);
    expect(fs.readdirSync(outside)).toEqual(['precious.txt']);
    const dir = tmp(fs.mkdtempSync(path.join(os.tmpdir(), 'kit-sync-')));
    expect(() => sync(SOURCE, dir)).toThrow(/not a git checkout/);
    expect(() => sync(SOURCE, path.resolve(SOURCE, '../..'))).toThrow(/the destination is the source/);
  });

  it('refuses main and master, and uncommitted changes in the kit folder, unless forced', async () => {
    const { sync, SOURCE } = await load();
    const main = tmp(makeRepo('main'));
    expect(() => sync(SOURCE, main)).toThrow(/on main/);
    expect(fs.existsSync(kit(main))).toBe(false);
    expect(sync(SOURCE, main, { force: true })).toEqual([]);
    const master = tmp(makeRepo('master'));
    expect(() => sync(SOURCE, master)).toThrow(/on master/);
    const dirty = tmp(makeRepo());
    fs.mkdirSync(kit(dirty), { recursive: true });
    fs.writeFileSync(path.join(kit(dirty), 'mine.txt'), 'uncommitted');
    expect(() => sync(SOURCE, dirty)).toThrow(/uncommitted/);
    expect(fs.existsSync(path.join(kit(dirty), 'mine.txt'))).toBe(true);
    expect(sync(SOURCE, dirty, { force: true })).toEqual([]);
    expect(fs.existsSync(path.join(kit(dirty), 'mine.txt'))).toBe(false);
  });
});

// The shared patterns (apple/LiveActivityKit/PATTERNS.md): pure models, and views that carry no logo, sound or payment control.
describe('LiveActivityKit shared patterns', () => {
  const strip = (f: string) => fs.readFileSync(`apple/LiveActivityKit/Sources/${f}`, 'utf8').replace(/\/\/.*$/gm, '');
  it('keeps the pattern models free of UI, ActivityKit, the network, sound and payment words', () => {
    const models = strip('LiveKitPatterns.swift');
    expect(models).not.toMatch(/import (ActivityKit|WidgetKit|UIKit|AppKit|SwiftUI|AVFoundation|AppIntents)|URLSession|AVAudio|AVSpeech/);
    expect(models).not.toMatch(/\b(pay|payment|price|amount|loyalty|checkout|cart|settle)/i);
  });
  it('draws with SF Symbols only: no image, no logo, no sound, no link and no payment control in the views', () => {
    const views = strip('LiveKitPatternViews.swift');
    expect(views).not.toMatch(/UIImage|NSImage|Image\((?!systemName:)|Asset|Bundle|AppIcon|Logo/i);
    expect(views).not.toMatch(/AVFoundation|AVAudio|AVSpeech|Button\(|Link\(|openURL|URLSession|\bpay\b|payment|loyalty|price|amount|\bcart\b|checkout/i);
    expect(views).not.toMatch(/import (ActivityKit|WidgetKit|UIKit|AppKit)/);
  });
  it('is listed in the app and the widget targets of Order (phase 7) and nowhere else', () => {
    const project = fs.readFileSync('apple/ios/App/App.xcodeproj/project.pbxproj', 'utf8');
    for (const file of ['LiveKitPatterns.swift', 'LiveKitPatternViews.swift', 'LiveKitCalm.swift', 'LiveKitCalmState.swift']) {
      // one file reference, and one build file in each of the two targets
      expect(project.match(new RegExp(`${file} in Sources \\*/ = \\{isa = PBXBuildFile`, 'g'))?.length, file).toBe(2);
    }
    // The settings page and the model it takes: the app only, never the widget extension.
    for (const file of ['LiveKitScreenPage.swift', 'LiveKitControlCenter.swift']) {
      expect(project.match(new RegExp(`${file} in Sources \\*/ = \\{isa = PBXBuildFile`, 'g'))?.length, file).toBe(1);
    }
  });
});
