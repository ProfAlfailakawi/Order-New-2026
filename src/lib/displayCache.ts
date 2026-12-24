// Firestore bills by document size, and the shop's shared documents are large. Every open shop page asks for the menu,
// the regions, the settings and the recent orders every 15 seconds; reading the same documents for each request was
// almost the whole database bill. The pages that only SHOW data share one copy of each document for a short while.
// Prices, availability and payment at checkout never read from here.

export class DisplayCache {
  private parts = new Map<string, { at: number; value: Promise<any> }>();

  constructor(private readonly now: () => number = Date.now) {}

  /** The kept copy when it is younger than `maxAgeMs`, otherwise one read shared by everyone waiting for it. */
  get<T>(id: string, maxAgeMs: number, load: () => Promise<T>): Promise<T> {
    const kept = this.parts.get(id);
    if (kept && this.now() - kept.at < maxAgeMs) return kept.value;
    const value = load();
    const entry = { at: this.now(), value };
    this.parts.set(id, entry);
    // A failed read is never remembered: the next request tries again.
    value.catch(() => { if (this.parts.get(id) === entry) this.parts.delete(id); });
    return value;
  }

  /** After this server writes, the next page reads the stored data again (a read already under way is not kept either). */
  clear() {
    this.parts.clear();
  }
}
