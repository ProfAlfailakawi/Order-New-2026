import LZString from "lz-string";

// The big shared lists (orders, invoices, customers…) live in appData/shared_company_data/shards/<key>.
// The admin app writes them in one of three shapes: a plain array, one compressed document or, once
// the list outgrows a single document, a small manifest plus several part documents.
//
// Incident 2026-12-23: this server did not know the third shape. It read the full invoice history as
// "empty", fell back to the short list mirrored in the root document, and then saved that short list
// over the history. Rules here since then:
//   1. A list that cannot be read in full is an error, never an empty list.
//   2. A write that would drop invoices, or empty a list that has rows, is refused.

export type ShardDocReader = (docId: string) => Promise<Record<string, any> | null>;

export interface ShardRead {
  exists: boolean;
  value: any[];
  manifest: Record<string, any> | null;
  /** The list as it was stored, before anyone edits `value` in place. Null when nothing is stored. */
  storedJson: string | null;
}

export interface ShardWrite {
  base: Record<string, any>;
  parts: Array<{ id: string; content: Record<string, any> }>;
  staleIds: string[];
}

// Same limits as the admin app (firestoreShardStorage.ts); Firestore's own ceiling is 1,048,576 bytes.
const SAFE_DOCUMENT_BYTES = 850_000;
const COMPRESS_THRESHOLD = 500_000;
const BASE64_PART_CHARS = 600_000;

const byteSize = (value: unknown) => Buffer.byteLength(typeof value === "string" ? value : JSON.stringify(value), "utf8");

function listFromJson(key: string, json: string): any[] {
  const parsed = JSON.parse(json);
  if (Array.isArray(parsed)) return parsed;
  if (Array.isArray(parsed?.[key])) return parsed[key];
  throw new Error(`Shard '${key}' does not hold a list.`);
}

const decompress = (text: string) => LZString.decompressFromBase64(text) || LZString.decompressFromUTF16(text) || "";

function partIdsOf(manifest: any): string[] {
  return manifest?.__segmentedShard && Array.isArray(manifest.partIds)
    ? manifest.partIds.map((id: any) => String(id || "")).filter(Boolean)
    : [];
}

// Parts are written once per generation and never edited, so the decoded text can be kept.
const decodedByKey = new Map<string, { generation: string; json: string }>();

/** Reads one shared list in whatever shape it is stored. Throws when it cannot be read in full. */
export async function readShard(key: string, readDoc: ShardDocReader): Promise<ShardRead> {
  const manifest = await readDoc(key);
  if (!manifest) return { exists: false, value: [], manifest: null, storedJson: null };

  const seen = (value: any[]): ShardRead => ({ exists: true, value, manifest, storedJson: JSON.stringify(value) });

  if (manifest.__segmentedShard) {
    const generation = String(manifest.generation || "");
    const kept = decodedByKey.get(key);
    if (kept && generation && kept.generation === generation) {
      return seen(listFromJson(key, kept.json));
    }
    const partIds = partIdsOf(manifest);
    if (!partIds.length || partIds.length !== Number(manifest.partCount || 0)) {
      throw new Error(`Shard '${key}' manifest is incomplete.`);
    }
    const parts = await Promise.all(partIds.map((id) => readDoc(id)));
    const encoded = parts.map((part, index) => {
      if (
        !part?.__shardPart ||
        String(part.key || "") !== key ||
        String(part.generation || "") !== generation ||
        Number(part.index) !== index
      ) {
        throw new Error(`Shard '${key}' part ${index + 1} is missing or does not match.`);
      }
      return String(part.chunk || "");
    }).join("");
    if (encoded.length !== Number(manifest.encodedLength || encoded.length)) {
      throw new Error(`Shard '${key}' is not complete.`);
    }
    const json = manifest.encoding === "lz64" ? decompress(encoded) : encoded;
    if (!json) throw new Error(`Shard '${key}' could not be decompressed.`);
    const value = listFromJson(key, json);
    if (generation) decodedByKey.set(key, { generation, json });
    return seen(value);
  }

  if (manifest.isCompressed && manifest.compressedData) {
    const json = decompress(String(manifest.compressedData));
    if (!json) throw new Error(`Shard '${key}' could not be decompressed.`);
    return seen(listFromJson(key, json));
  }
  if (Array.isArray(manifest[key])) return seen(manifest[key]);
  if (Array.isArray(manifest.items)) return seen(manifest.items);
  return { exists: true, value: [], manifest, storedJson: null };
}

const rowId = (row: any) => String(row?.id || "").trim().toUpperCase();

/** Throws when saving `next` over `stored` would lose history. Invoices are never removed by this server. */
export function assertNoHistoryLoss(key: string, stored: any[], next: any[]) {
  if (key === "invoices") {
    const nextIds = new Set(next.map(rowId));
    const lost = stored.map(rowId).filter((id) => id && !nextIds.has(id));
    if (lost.length) {
      throw new Error(`Refused to save 'invoices': ${lost.length} stored invoice(s) would be lost (${lost.slice(0, 5).join(", ")}).`);
    }
  } else if (stored.length > 1 && next.length === 0) {
    throw new Error(`Refused to save '${key}': ${stored.length} stored rows would be replaced by an empty list.`);
  }
}

/** The documents to write for one shared list, in a shape the admin app reads. */
export function planShardWrite(key: string, value: any[], previousManifest: any = null): ShardWrite {
  const json = JSON.stringify(Array.isArray(value) ? value : []);
  const updatedAt = new Date().toISOString();
  const stale = partIdsOf(previousManifest);

  if (byteSize(json) <= COMPRESS_THRESHOLD) {
    return { base: { [key]: JSON.parse(json), isCompressed: false, updatedAt }, parts: [], staleIds: stale };
  }
  const encoded = LZString.compressToBase64(json);
  if (byteSize(encoded) <= SAFE_DOCUMENT_BYTES) {
    return { base: { compressedData: encoded, isCompressed: true, updatedAt }, parts: [], staleIds: stale };
  }

  const generation = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  const chunks: string[] = [];
  for (let at = 0; at < encoded.length; at += BASE64_PART_CHARS) chunks.push(encoded.slice(at, at + BASE64_PART_CHARS));
  const parts = chunks.map((chunk, index) => ({
    id: `${key}__v2__${generation}__${String(index + 1).padStart(4, "0")}`,
    content: { __shardPart: true, formatVersion: 2, key, generation, index, partCount: chunks.length, chunk },
  }));
  return {
    base: {
      [key]: [],
      isCompressed: false,
      __segmentedShard: true,
      formatVersion: 2,
      key,
      generation,
      encoding: "lz64",
      partIds: parts.map((part) => part.id),
      partCount: parts.length,
      encodedLength: encoded.length,
      rawByteLength: byteSize(json),
      storedByteLength: encoded.length,
      updatedAt,
    },
    parts,
    staleIds: stale,
  };
}
