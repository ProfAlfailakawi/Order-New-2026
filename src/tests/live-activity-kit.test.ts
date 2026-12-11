import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { manifestOf } from '../../apple/LiveActivityKit/verify.mjs';

// LiveActivityKit is copied byte for byte into every app (apple/LiveActivityKit/README.md).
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
