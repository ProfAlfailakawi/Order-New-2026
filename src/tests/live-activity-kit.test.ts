import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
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
