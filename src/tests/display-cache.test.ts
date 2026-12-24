import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { DisplayCache } from '../lib/displayCache';

describe('DisplayCache', () => {
  it('reads once for many visitors, and again when the copy is old', async () => {
    let now = 1000;
    const cache = new DisplayCache(() => now);
    const load = vi.fn(async () => now);
    expect(await Promise.all([cache.get('a', 60_000, load), cache.get('a', 60_000, load)])).toEqual([1000, 1000]);
    now += 59_999;
    expect(await cache.get('a', 60_000, load)).toBe(1000);
    now += 1;
    expect(await cache.get('a', 60_000, load)).toBe(61_000);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('honours a shorter age asked for by one reader', async () => {
    let now = 0;
    const cache = new DisplayCache(() => now);
    const load = vi.fn(async () => now);
    await cache.get('a', 60_000, load);
    now = 10_000;
    expect(await cache.get('a', 10_000, load)).toBe(10_000);
  });

  it('never remembers a failed read', async () => {
    const cache = new DisplayCache();
    await expect(cache.get('a', 60_000, async () => { throw new Error('down'); })).rejects.toThrow('down');
    expect(await cache.get('a', 60_000, async () => 'ok')).toBe('ok');
  });

  it('drops a read that began before a write', async () => {
    const cache = new DisplayCache();
    let finish: (v: string) => void = () => undefined;
    const old = cache.get('a', 60_000, () => new Promise<string>((resolve) => { finish = resolve; }));
    cache.clear();
    expect(await cache.get('a', 60_000, async () => 'new')).toBe('new');
    finish('old');
    expect(await old).toBe('old');
    expect(await cache.get('a', 60_000, async () => 'newer')).toBe('new');
  });
});

describe('only display pages use the kept copy', () => {
  const server = readFileSync('server.ts', 'utf8');
  it('is used by exactly the read-only pages', () => {
    const users = [...server.matchAll(/await getDisplayData\(/g)].map((m) => {
      const before = server.slice(0, m.index);
      const route = before.lastIndexOf('app.get("');
      const other = Math.max(before.lastIndexOf('app.post("'), before.lastIndexOf('app.patch("'), before.lastIndexOf('\nasync function '));
      return other > route ? before.slice(other).match(/(?:function |\(")([^("]+)/)?.[1] : server.slice(route + 9).split('"')[0];
    });
    expect(users.sort()).toEqual([
      '/api/customer-menu', '/api/products', '/api/recent-fomo', '/api/regions', '/api/settings',
      '/api/squad-gamification', '/api/top-products', 'orderLiveContact',
    ]);
  });
  it('is emptied everywhere the short-lived cache is', () => {
    expect(server.match(/_appDataKeyedCache\.clear\(\)/g)).toHaveLength(1);
  });
});
