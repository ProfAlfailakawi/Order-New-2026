import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { isReorderable, isSoldOut, soldOutSkippedDesc } from '../lib/reorderAvailability';
import { isUnavailable } from '../native/orderNativeRoutes';

describe('reorder skips sold-out dishes', () => {
  it('treats any truthy isOutOfStock as sold out (website rule)', () => {
    for (const v of [true, 'true', 1, 'yes']) expect(isSoldOut({ isOutOfStock: v })).toBe(true);
    for (const v of [false, undefined, null, 0, '']) expect(isSoldOut({ isOutOfStock: v })).toBe(false);
    expect(isSoldOut(null)).toBe(false);
  });

  it('isReorderable keeps the old visibility checks and adds sold-out', () => {
    expect(isReorderable({ id: 'a' })).toBe(true);
    expect(isReorderable({ id: 'a', isOutOfStock: true })).toBe(false);
    expect(isReorderable({ id: 'a', isOutOfStock: 'true' })).toBe(false);
    expect(isReorderable({ id: 'a', isActive: false })).toBe(false);
    expect(isReorderable({ id: 'a', isHidden: true })).toBe(false);
    expect(isReorderable({ id: 'a', visible: false })).toBe(false);
    expect(isReorderable(undefined)).toBe(false);
  });

  it('names the skipped items using the site wording «نفذت الكمية»', () => {
    const desc = soldOutSkippedDesc(['مجبوس دجاج', 'هريس', 'مجبوس دجاج', '']);
    expect(desc).toContain('نفذت الكمية');
    expect(desc).toContain('«مجبوس دجاج»، «هريس»');
    expect(desc.match(/مجبوس دجاج/g)).toHaveLength(1);
    expect(soldOutSkippedDesc([])).toContain('بعض الأصناف');
  });

  it('handleZeroClickOrder uses the shared rule', () => {
    const src = readFileSync(resolve(__dirname, '../pages/CustomerSite.tsx'), 'utf8');
    const start = src.indexOf('const handleZeroClickOrder = async');
    const body = src.slice(start, src.indexOf('const addToCart =', start));
    expect(body).toContain('isReorderable(product)');
    expect(body).toContain('soldOutSkippedDesc(result.soldOutNames)');
    // top-seller fallback: same rule (hidden/sold-out never suggested)
    expect(body.match(/isReorderable\(p\) &&/g)?.length).toBe(2);
    expect(body).not.toContain('isHidden !== false');
  });

  it('?reorder= link handler uses the shared rule and notice', () => {
    const src = readFileSync(resolve(__dirname, '../pages/CustomerSite.tsx'), 'utf8');
    const start = src.indexOf('const reorderId = searchParams.get("reorder")');
    const body = src.slice(start, src.indexOf('const handleZeroClickOrder = async', start));
    expect(body).toContain('isReorderable(product)');
    expect(body).toContain('soldOutSkippedDesc(soldOutNames)');
  });

  it('hidden products are never reorderable (isHidden true means hidden)', () => {
    expect(isReorderable({ id: 'a', isHidden: true })).toBe(false);
    expect(isReorderable({ id: 'a', isHidden: false })).toBe(true);
    expect(isReorderable({ id: 'a' })).toBe(true);
  });
});

describe('native isUnavailable matches the website truthiness rule', () => {
  it('any truthy isOutOfStock is unavailable', () => {
    expect(isUnavailable({ isOutOfStock: true })).toBe(true);
    expect(isUnavailable({ isOutOfStock: 'true' })).toBe(true);
    expect(isUnavailable({ isOutOfStock: 1 })).toBe(true);
    expect(isUnavailable({ isOutOfStock: false })).toBe(false);
    expect(isUnavailable({ isActive: false })).toBe(true);
    expect(isUnavailable({})).toBe(false);
    expect(isUnavailable(null)).toBe(true);
  });
});
