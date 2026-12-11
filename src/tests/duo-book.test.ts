import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { duoFoldX, DUO_BOOK_QUERY } from '../lib/duoBook';

// Duo rules v1.0 q7: two pages around the hinge in the app, nothing across it.
describe('Duo open landscape book', () => {
  it('finds the fold in screen coordinates, whichever side the clock column is on', () => {
    expect(duoFoldX({ width: 951, screenLong: 951, widgetSide: 'right' })).toBe(476);
    expect(duoFoldX({ width: 866, screenLong: 951, widgetSide: 'right' })).toBe(476);
    expect(duoFoldX({ width: 866, screenLong: 951, widgetSide: 'left' })).toBe(391);
    expect(duoFoldX({ width: 951, screenLong: 951, geometry: { width: 951, divisions: [{ x: 466, width: 20, height: 669 }] } })).toBe(476);
    expect(duoFoldX({ width: 600, screenLong: 2000 })).toBe(300);
  });

  it('keeps the book to the Duo app and its CSS query in step with the script', () => {
    const css = fs.readFileSync('src/duo.css', 'utf8');
    const block = css.slice(css.indexOf('«كتاب مفتوح»'));
    expect(block).toContain(`@media screen and ${DUO_BOOK_QUERY}`);
    expect(block).toMatch(/html\[data-device='duo'\]\[data-shell='app'\] body \.customer-signature-shell:has/);
  });
});
