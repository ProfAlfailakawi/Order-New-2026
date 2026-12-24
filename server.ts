import "dotenv/config";
import express from "express";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";
import axios from "axios";
import { createServer as createViteServer } from "vite";
import path from "path";
import { fileURLToPath } from "url";
import fs from "fs";
import nodeHttp2 from "node:http2";
import nodeCrypto from "node:crypto";
import LZString from "lz-string";
import { initializeApp } from "firebase/app";
import admin from "firebase-admin";
import { getMessaging } from "firebase-admin/messaging";
import { getFirestore as getAdminFirestore } from "firebase-admin/firestore";
import { GoogleGenAI, Type } from "@google/genai";
import {
  generateStructured,
  getAiUsageSnapshot,
  clientIpOf,
  AiBudgetError,
} from "./src/lib/aiGateway.ts";
import {
  toCatalog,
  suggestOrderForMe,
  answerOrderSupport,
  suggestUpsell,
} from "./src/lib/aiOrderService.ts";
import { PAYMENT_RETURN_HEAD, PAYMENT_RETURN_KICKER, PAYMENT_RETURN_SADU, PAYMENT_RETURN_SHELL, PAYMENT_RETURN_WAITING } from "./src/lib/paymentReturnLook";
import { canManageFulfillment, fulfillmentQueue, fulfillmentStage, nextFulfillmentStage, type FulfillmentStage } from "./src/lib/orderFulfillment";
import { checkStoreStatus, getConfiguredStoreStatus } from "./src/lib/storeAvailability";
import { DisplayCache } from "./src/lib/displayCache";
import { assertNoHistoryLoss, planShardWrite, readShard, type ShardRead } from "./src/lib/appDataShards";
import { verifyUPaymentsPayment, cleanGatewayId, isPlainFailure, type PaymentVerdict } from "./src/lib/upaymentsVerify";
import { isUPaymentsRateLimited, UPAYMENTS_BUSY_MESSAGE } from "./src/lib/upaymentsRateLimit";
import { adminPushText, diwaniyaPushText, pushCategory, type AdminPushDetail, type DiwaniyaPushDetail } from "./src/lib/pushPrivacy";
import {
  LIVE_ACTIVITY_WINDOW_MS,
  LIVE_HEARTBEAT_AFTER_MS,
  MAX_LIVE_ACTIVITIES_PER_ORDER,
  WindowBudget,
  activeOrderIdsByOwner,
  findLiveRecord,
  isUsableOrdersRead,
  liveActivityRegistrationFailure,
  orderLiveClientKeys,
  decideLivePush,
  liveActivityAps,
  mayStartRemoteCard,
  nextLiveWake,
  orderLiveReading,
  orderOwnerPhones,
  liveRelevance,
  remoteStartCandidates,
  MAX_START_TOKENS_PER_PHONE,
  START_TOKEN_TTL_MS,
  LIVE_ACTIVITY_MAX_MS,
  otherActiveOrders,
  planOrderLivePush,
  readShardArrayStrict,
  removedOrderPush,
  trackMissingOrder,
} from "./src/lib/orderLivePush";
import { createGlance, firestoreGlanceStore, glanceApns, glanceBearer, glanceFcmSender, createOwnerDispatch, glanceSha } from "./src/lib/widgetGlance";
import { orderGlanceHashes, orderGlanceReading, ordersOfOwner } from "./src/lib/orderWidget";
import { orderLiveTriggerAuth, spacedRunner, startOncePerDevice } from "./src/lib/orderLiveTrigger";
import { createOrderLiveFcmSender, orderFcmRegistrationIsRevoked, orderFcmTokenMatches, orderLiveFcmData, validOrderFcmToken } from "./src/lib/orderLiveFcm";
import { OAuth2Client } from "google-auth-library";
import { orderLiveState, orderReference } from "./src/native/orderStatus";
import { shouldRejectPaymentAmount, PAYMENT_AMOUNT_MISMATCH_MESSAGE } from "./src/lib/paymentAmountCheck";
import { TrackLookupBudget, limitTrackedOrder } from "./src/lib/trackPrivacy";
import { readDeliverySlot } from "./src/lib/deliverySlots";
import { packCustomerMenuProducts } from "./src/lib/customerMenuTransport.ts";
import { calculateItemTotalWithAddons, normalizeAddons } from "./src/utils/priceCalculation";
import {
  brotliCompress,
  constants as zlibConstants,
  gzip,
} from "node:zlib";
import { promisify } from "node:util";

import { upaymentsHmacHeaders, upaymentsWebhookGate } from "./src/lib/upaymentsHmac";
// Initialize Gemini SDK with User-Agent telemetry
const aiClient = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      "User-Agent": "aistudio-build",
    },
  },
});

import {
  initializeFirestore,
  setLogLevel,
  collection,
  getDocs,
  doc,
  getDoc,
  addDoc,
  updateDoc,
  setDoc,
  query,
  where,
  orderBy,
  limit,
  runTransaction,
} from "firebase/firestore";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Escapes a value for safe interpolation into server-rendered HTML responses.
// Also neutralizes breakout from HTML attributes and (because browsers do not
// HTML-decode inside <script>) from JavaScript string literals embedded in the
// same markup. Legitimate order IDs / URLs (alphanumerics, dashes, slashes,
// query separators) are left visually unchanged in the rendered page.
function escapeHtml(value: unknown): string {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// Fallback in-memory DB
let localFallbackDB: any = {
  products: [],
  supplierCopies: [],
  orders: [],
  invoices: [],
  customers: [],
  zones: [],
  settings: {},
  promocodes: []
};

// Attempt to load entire fallback from file first
try {
  if (fs.existsSync(path.join(__dirname, "app_data_fallback.json"))) {
    console.log("Loading app_data_fallback.json");
    const fileData = JSON.parse(fs.readFileSync(path.join(__dirname, "app_data_fallback.json"), "utf8"));
    localFallbackDB = { ...localFallbackDB, ...fileData };
  } else {
    // legacy migrations
    if (fs.existsSync(path.join(__dirname, "shared_products.json"))) {
      console.log("Loading shared_products.json - length=", JSON.parse(fs.readFileSync(path.join(__dirname, "shared_products.json"), "utf8"))?.length);
      localFallbackDB.products = JSON.parse(fs.readFileSync(path.join(__dirname, "shared_products.json"), "utf8"));
    }
    if (fs.existsSync(path.join(__dirname, "suppliers.json"))) {
      console.log("Loading suppliers.json");
      localFallbackDB.supplierCopies = JSON.parse(fs.readFileSync(path.join(__dirname, "suppliers.json"), "utf8")).flatMap((s:any) => s.products || []);
    }
  }
} catch(e) {
  console.log("Could not load local data files", e);
}
console.log("INITIAL FALLBACK DB products size: ", localFallbackDB.products.length);


// Read firebase config safely for Node ESM
const firebaseConfig = JSON.parse(
  fs.readFileSync(path.join(__dirname, "firebase-applet-config.json"), "utf8"),
);

const appClient = initializeApp(firebaseConfig);
setLogLevel("silent");
const db = initializeFirestore(
  appClient,
  { experimentalAutoDetectLongPolling: true },
  firebaseConfig.firestoreDatabaseId || "(default)",
);

let adminMessaging: ReturnType<typeof getMessaging> | null = null;
let adminDb: ReturnType<typeof getAdminFirestore> | null = null;
try {
  const adminApp = admin.apps.length
    ? admin.app()
    : admin.initializeApp({ projectId: firebaseConfig.projectId });
  adminMessaging = getMessaging(adminApp);
  adminDb = (process.env.NODE_ENV === "test" || process.env.VITEST === "true") ? null : getAdminFirestore(adminApp, firebaseConfig.firestoreDatabaseId || "(default)");
} catch (error: any) {
  console.warn("[DIWANIYA_PUSH] Firebase Admin messaging disabled:", error?.message || String(error));
}
const orderLiveFcm = createOrderLiveFcmSender({
  enabled: () => process.env.ORDER_ANDROID_LIVE_FCM === "1",
  messaging: () => adminMessaging,
});

/** Tests run with no database; a test may lend an in-memory one. Does nothing outside tests. */
export function lendDatabaseToTests(store: any) {
  if (process.env.VITEST === "true") adminDb = store;
}

function handleAdminDbError(error: any, contextMsg: string) {
  const errMsg = String(error?.message || error || "");
  const isPermissionDenied = errMsg.includes("PERMISSION_DENIED") || errMsg.includes("insufficient permissions") || String(error?.code) === "7";
  if (isPermissionDenied) {
    console.info(`[ADMIN_DB_INFO] Admin SDK lacks role permissions (${contextMsg}). Disabling Admin Firestore and using Client SDK for subsequent actions.`);
    adminDb = null;
  } else {
    console.warn(`[ADMIN_DB_WARN] Admin database exception (${contextMsg}):`, error);
  }
}

let _appDataCache: any = null;
let _appDataCacheTime = 0;
const _appDataKeyedCache = new Map<string, { time: number; data: any }>();
const CACHE_TTL = 250; // Keep app reads quick without hiding fresh payment/order writes
// What the shop shows may be up to a minute behind the admin app; checkout always reads the stored data.
const DISPLAY_TTL_MS = 60_000;
// The diwaniya page polls while a join request waits for approval.
const SQUAD_DISPLAY_TTL_MS = 10_000;
const CONTACT_TTL_MS = 10 * 60_000;
const displayCache = new DisplayCache();

function clearSharedDataCaches() {
  _appDataKeyedCache.clear();
  displayCache.clear();
}

const brotliCompressAsync = promisify(brotliCompress);
const gzipAsync = promisify(gzip);

// Compression is deliberately scoped to the read-only customer menu response.
// Payment, order creation, callbacks and notification endpoints keep their current
// transport path untouched.
async function sendCompressedCustomerMenuJson(
  req: express.Request,
  res: express.Response,
  payload: any,
) {
  const json = JSON.stringify(payload);
  const input = Buffer.from(json, "utf8");
  const acceptedEncodings = String(req.headers["accept-encoding"] || "");

  res.type("application/json; charset=utf-8");
  res.setHeader("Vary", "Accept-Encoding");
  try {
    if (acceptedEncodings.includes("br")) {
      const body = await brotliCompressAsync(input, {
        params: {
          [zlibConstants.BROTLI_PARAM_QUALITY]: 4,
          [zlibConstants.BROTLI_PARAM_SIZE_HINT]: input.length,
        },
      });
      res.setHeader("Content-Encoding", "br");
      return res.send(body);
    }
    if (acceptedEncodings.includes("gzip")) {
      const body = await gzipAsync(input, { level: 6 });
      res.setHeader("Content-Encoding", "gzip");
      return res.send(body);
    }
  } catch (compressionError) {
    console.warn("[CUSTOMER_MENU] Compression skipped:", compressionError);
  }
  return res.send(input);
}

// Same transport-only compression, reused by the other read-only GET endpoints
// (appdata/settings/regions/track/gamification/products). The decoded response
// bytes are identical to res.json(); write paths, payment, order creation,
// callbacks and notification endpoints keep their current transport untouched.
async function sendCompressedReadOnlyJson(
  req: express.Request,
  res: express.Response,
  payload: any,
) {
  const json = JSON.stringify(payload);
  const input = Buffer.from(json, "utf8");

  res.type("application/json; charset=utf-8");
  if (input.length < 1024) return res.send(input); // too small to benefit

  res.setHeader("Vary", "Accept-Encoding");
  const acceptedEncodings = String(req.headers["accept-encoding"] || "");
  try {
    if (acceptedEncodings.includes("br")) {
      const body = await brotliCompressAsync(input, {
        params: {
          [zlibConstants.BROTLI_PARAM_QUALITY]: 4,
          [zlibConstants.BROTLI_PARAM_SIZE_HINT]: input.length,
        },
      });
      res.setHeader("Content-Encoding", "br");
      return res.send(body);
    }
    if (acceptedEncodings.includes("gzip")) {
      const body = await gzipAsync(input, { level: 6 });
      res.setHeader("Content-Encoding", "gzip");
      return res.send(body);
    }
  } catch (compressionError) {
    console.warn("[READ_ONLY_JSON] Compression skipped:", compressionError);
  }
  return res.send(input);
}

const SHARDED_APPDATA_KEYS = [
  "orders",
  "invoices",
  "customers",
  "expenses",
  "testimonials",
  "products",
  "supplierCopies",
  "pulseAnalysisHistory",
  "pulseReviews",
  "campaigns",
  "squads",
  "promocodes",
  "aiLearningMemory",
  "pulseArchiveAnalysis",
  "deepArchiveAnalysis",
  "nameMatchMemory",
] as const;

type ShardedAppDataKey = (typeof SHARDED_APPDATA_KEYS)[number];

// Document readers for the shared lists, one per SDK. `get` is a transaction's own read when inside one.
const sharedShardDoc = (id: string) => adminDb.collection("appData").doc("shared_company_data").collection("shards").doc(id);
const clientShardDoc = (id: string) => doc(db, "appData", "shared_company_data", "shards", id);
const adminShardReader = (get: (ref: any) => Promise<any> = (ref) => ref.get()) => async (id: string) => {
  const snap = await get(sharedShardDoc(id));
  return snap.exists ? snap.data() || {} : null;
};
const clientShardReader = (get: (ref: any) => Promise<any> = (ref) => getDoc(ref)) => async (id: string) => {
  const snap = await get(clientShardDoc(id));
  return snap.exists() ? snap.data() || {} : null;
};

// Saves the changed lists inside a transaction. Each list must have been read in full in the same
// transaction (`reads`), so nothing is saved over history this server has not seen.
function writeShardsInTransaction(
  transaction: any,
  refOf: (id: string) => any,
  updates: any,
  reads: Map<string, ShardRead>,
) {
  for (const key of SHARDED_APPDATA_KEYS) {
    if (!Array.isArray(updates[key])) continue;
    const stored = reads.get(key);
    if (!stored) throw new Error(`Refused to save '${key}': it was not read first.`);
    // Most updates touch one list only; the others stay as they are.
    if (stored.storedJson === JSON.stringify(updates[key])) continue;
    assertNoHistoryLoss(key, stored.storedJson ? JSON.parse(stored.storedJson) : [], updates[key]);
    const plan = planShardWrite(key, updates[key], stored.manifest);
    for (const part of plan.parts) transaction.set(refOf(part.id), part.content);
    transaction.set(refOf(key), plan.base);
    for (const id of plan.staleIds) transaction.delete(refOf(id));
  }
}

function rootPayloadWithShardPlaceholders(data: any) {
  const rootPayload = { ...(data || {}) };
  for (const key of SHARDED_APPDATA_KEYS) {
    if (Array.isArray(rootPayload[key])) {
      // The admin app stores large arrays in appData/shared_company_data/shards/*.
      // Keep the root document small and always read the shard back in getAppData().
      rootPayload[key] = [];
    }
  }
  return rootPayload;
}

async function loadSharedShard(key: ShardedAppDataKey) {
  if (adminDb) {
    try {
      const read = await readShard(key, adminShardReader());
      if (read.exists) return read.value;
    } catch (error) {
      handleAdminDbError(error, `loadSharedShard:${key}`);
    }
  }

  try {
    const read = await readShard(key, clientShardReader());
    if (read.exists) return read.value;
  } catch (error) {
    console.warn(`[CLIENT_DB] Shard read failed for ${key}:`, error);
  }
  return [];
}

async function mergeSharedShards(rootData: any) {
  const merged = { ...(rootData || {}) };
  const shardEntries = await Promise.all(
    SHARDED_APPDATA_KEYS.map(async (key) => [key, await loadSharedShard(key)] as const),
  );
  for (const [key, value] of shardEntries) {
    if (Array.isArray(value) && value.length > 0) {
      merged[key] = value;
    }
  }
  return merged;
}


async function getAppDataForKeys(keysToLoad: readonly ShardedAppDataKey[] = []) {
  const uniqueKeys = Array.from(new Set(keysToLoad)).filter((key): key is ShardedAppDataKey =>
    (SHARDED_APPDATA_KEYS as readonly string[]).includes(key)
  ).sort();
  const cacheKey = uniqueKeys.join("|") || "root";
  const cached = _appDataKeyedCache.get(cacheKey);
  if (cached && Date.now() - cached.time < CACHE_TTL) return cached.data;

  let rootData: any = null;
  if (adminDb) {
    try {
      const d = await adminDb.collection("appData").doc("shared_company_data").get();
      if (d.exists) rootData = d.data() || {};
    } catch (error) {
      handleAdminDbError(error, `getAppDataForKeys:${cacheKey}`);
    }
  }

  if (!rootData) {
    try {
      const d = await getDoc(doc(db, "appData", "shared_company_data"));
      if (d.exists()) rootData = d.data() || {};
    } catch (error) {
      console.warn(`[CLIENT_DB] Light read failed for ${cacheKey}`, error);
    }
  }

  if (!rootData) rootData = localFallbackDB;
  const data = { ...(rootData || {}) };
  await Promise.all(uniqueKeys.map(async (key) => {
    const value = await loadSharedShard(key);
    if (Array.isArray(value) && value.length > 0) data[key] = value;
  }));
  _appDataKeyedCache.set(cacheKey, { time: Date.now(), data });
  return data;
}

/** The same data as getAppDataForKeys, for pages that only show it: each document is read at most once per `maxAgeMs`. */
async function getDisplayData(keys: readonly ShardedAppDataKey[] = [], maxAgeMs = DISPLAY_TTL_MS) {
  if (adminDb) {
    try {
      const [root, ...lists] = await Promise.all([
        displayCache.get("root", maxAgeMs, async () => {
          const snap = await adminDb!.collection("appData").doc("shared_company_data").get();
          if (!snap.exists) throw new Error("shared_company_data is missing");
          return snap.data() || {};
        }),
        ...keys.map((key) => displayCache.get(`shard:${key}`, maxAgeMs, async () => (await readShard(key, adminShardReader())).value)),
      ]);
      // Handlers fill in defaults on `settings`, so each request gets its own copy of it.
      const data: any = { ...root, ...(root.settings ? { settings: structuredClone(root.settings) } : {}) };
      keys.forEach((key, index) => { if (lists[index].length > 0) data[key] = lists[index]; });
      return data;
    } catch (error) {
      console.warn("[DISPLAY_CACHE] Shared read failed; reading directly:", error instanceof Error ? error.message : error);
    }
  }
  return getAppDataForKeys(keys);
}

async function rejectCheckoutWhenStoreClosed(res: express.Response) {
  try {
    const data = await getAppDataForKeys([]);
    const availability = checkStoreStatus(getConfiguredStoreStatus(data));
    if (availability.isOpen) return false;

    res.status(409).json({
      code: "STORE_CLOSED",
      error: availability.message,
      formattedHours: availability.formattedHours,
      todayText: availability.todayText,
      weeklyList: availability.weeklyList,
    });
    return true;
  } catch (error: any) {
    // Availability checks must never interfere with a healthy checkout when the status source is unavailable.
    console.warn("[STORE_STATUS] Availability check skipped:", error?.message || String(error));
    return false;
  }
}

async function getAppData() {
  if (_appDataCache && Date.now() - _appDataCacheTime < CACHE_TTL) {
    return _appDataCache;
  }

  if (adminDb) {
    try {
      const d = await adminDb.collection("appData").doc("shared_company_data").get();
      if (d.exists) {
        const rootData = d.data() || {};
        _appDataCache = await mergeSharedShards(rootData);
        _appDataCacheTime = Date.now();
        return _appDataCache;
      }
    } catch (error) {
      handleAdminDbError(error, "getAppData");
    }
  }

  try {
    const d = await getDoc(doc(db, "appData", "shared_company_data"));
    if (d.exists()) {
      const rootData = d.data();
      _appDataCache = await mergeSharedShards(rootData);
      _appDataCacheTime = Date.now();
      return _appDataCache;
    }
  } catch (error) {
    console.warn("[CLIENT_DB] Read failed or restricted", error);
  }

  return localFallbackDB;
}



const calculateSplitPaymentSummary = (order: any) => {
  const splitPayments = Array.isArray(order?.splitPayments) ? order.splitPayments : [];
  const total = Number(order?.total || order?.totalAmount || 0);

  const paidAmount = splitPayments.reduce((sum: number, split: any) => {
    const status = String(split?.status || "").toLowerCase();
    const isPaid = status === "paid" || status === "captured" || status === "success" || status === "successful";
    return isPaid ? sum + Number(split?.amount || 0) : sum;
  }, 0);

  const remainingAmount = Math.max(0, total - paidAmount);
  const isFullyPaid = total > 0 && paidAmount + 0.001 >= total;

  return { total, paidAmount, remainingAmount, isFullyPaid };
};


const removeUndefinedDeep = (value: any): any => {
  if (Array.isArray(value)) {
    return value.map(removeUndefinedDeep);
  }

  if (value && typeof value === "object") {
    const cleaned: any = {};
    for (const [key, val] of Object.entries(value)) {
      if (val === undefined) continue;
      cleaned[key] = removeUndefinedDeep(val);
    }
    return cleaned;
  }

  return value;
};

async function readShardsForWrite(data: any, reader: (id: string) => Promise<any>) {
  const keys = SHARDED_APPDATA_KEYS.filter((key) => Array.isArray(data[key]));
  return new Map(await Promise.all(keys.map(async (key) => [key, await readShard(key, reader)] as const)));
}

async function updateAppData(data: any) {
  const cleanedData = removeUndefinedDeep(data);
  if (adminDb) {
    try {
      const docRef = adminDb.collection("appData").doc("shared_company_data");
      await adminDb.runTransaction(async (transaction) => {
        const reads = await readShardsForWrite(cleanedData, adminShardReader((ref) => transaction.get(ref)));
        transaction.set(docRef, rootPayloadWithShardPlaceholders(cleanedData), { merge: true });
        writeShardsInTransaction(transaction, sharedShardDoc, cleanedData, reads);
      });
      _appDataCache = null;
      _appDataCacheTime = 0;
      clearSharedDataCaches();
      return;
    } catch (error) {
      handleAdminDbError(error, "updateAppData");
    }
  }

  try {
    const docRef = doc(db, "appData", "shared_company_data");
    await runTransaction(db, async (transaction) => {
      const reads = await readShardsForWrite(cleanedData, clientShardReader((ref) => transaction.get(ref)));
      transaction.set(docRef, rootPayloadWithShardPlaceholders(cleanedData), { merge: true });
      writeShardsInTransaction(transaction, clientShardDoc, cleanedData, reads);
    });
    _appDataCache = null;
    _appDataCacheTime = 0;
    clearSharedDataCaches();
  } catch (error) {
    console.warn("[CLIENT_DB] Write failed, updating local in-memory fallback", error);
    localFallbackDB = { ...localFallbackDB, ...data };
    try {
      fs.writeFileSync(path.join(__dirname, "app_data_fallback.json"), JSON.stringify(localFallbackDB, null, 2));
    } catch (err) {
      console.warn("Could not save to disk:", err);
    }
  }
}

/**
 * Transaction-safe update helper.
 * Use this for any update that involves arrays (orders, invoices, customers)
 * to prevent race conditions.
 */
async function updateAppDataAtomically(
  updater: (currentData: any) => any,
  keysToLoad: readonly ShardedAppDataKey[] = SHARDED_APPDATA_KEYS,
) {
  if (adminDb) {
    try {
      const docRef = adminDb.collection("appData").doc("shared_company_data");
      await adminDb.runTransaction(async (transaction) => {
        const sDoc = await transaction.get(docRef);

        let currentData: any = {};
        let isNew = false;
        const reads = new Map<string, ShardRead>();
        const readList = adminShardReader((ref) => transaction.get(ref));
        if (!sDoc.exists) {
          isNew = true;
          currentData = localFallbackDB;
        } else {
          currentData = sDoc.data() || {};
        }
        for (const key of keysToLoad) {
          const read = await readShard(key, readList);
          reads.set(key, read);
          if (read.value.length > 0) currentData[key] = read.value;
        }

        const updates = removeUndefinedDeep(updater(currentData));

        if (updates) {
          const rootUpdates = rootPayloadWithShardPlaceholders(updates);
          if (isNew) {
            transaction.set(docRef, { ...rootPayloadWithShardPlaceholders(currentData), ...rootUpdates }, { merge: true });
          } else {
            transaction.update(docRef, rootUpdates);
          }
          writeShardsInTransaction(transaction, sharedShardDoc, updates, reads);
        } else if (isNew) {
          transaction.set(docRef, currentData);
        }
      });
      _appDataCache = null;
      _appDataCacheTime = 0;
      clearSharedDataCaches();
      return true;
    } catch (error) {
      handleAdminDbError(error, "updateAppDataAtomically");
    }
  }

  try {
    const docRef = doc(db, "appData", "shared_company_data");
    await runTransaction(db, async (transaction) => {
      const sDoc = await transaction.get(docRef);

      let currentData: any = {};
      let isNew = false;
      const reads = new Map<string, ShardRead>();
      const readList = clientShardReader((ref) => transaction.get(ref));
      if (!sDoc.exists()) {
        isNew = true;
        currentData = localFallbackDB;
      } else {
        currentData = sDoc.data();
      }
      for (const key of keysToLoad) {
        const read = await readShard(key, readList);
        reads.set(key, read);
        if (read.value.length > 0) currentData[key] = read.value;
      }

      const updates = removeUndefinedDeep(updater(currentData));

      if (updates) {
        const rootUpdates = rootPayloadWithShardPlaceholders(updates);
        if (isNew) {
          transaction.set(docRef, { ...rootPayloadWithShardPlaceholders(currentData), ...rootUpdates }, { merge: true });
        } else {
          transaction.update(docRef, rootUpdates);
        }
        writeShardsInTransaction(transaction, clientShardDoc, updates, reads);
      } else if (isNew) {
        transaction.set(docRef, currentData);
      }
    });
    _appDataCache = null;
    _appDataCacheTime = 0;
    clearSharedDataCaches();
    return true;
  } catch (err) {
    console.error("[CLIENT_DB] Atomic update failed", err);
    return false;
  }
}

async function sendAdminPushDirectOnce(input: {
  eventId: string;
  title: string;
  body: string;
  alertType: string;
  orderId?: string;
  invoiceId?: string;
  url?: string;
  detail?: AdminPushDetail;
}) {
  if (!adminMessaging || !adminDb || !input?.eventId) {
    return { success: false, skipped: true, reason: "admin-push-not-ready" };
  }

  const eventRef = adminDb.collection("pushEvents").doc(String(input.eventId));
  try {
    await eventRef.create({
      eventId: String(input.eventId),
      source: "order-server-direct-push",
      status: "claimed",
      alertType: input.alertType,
      orderId: input.orderId || null,
      invoiceId: input.invoiceId || null,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });
  } catch (error: any) {
    const msg = String(error?.code || error?.message || "");
    if (msg.includes("already-exists") || msg.includes("ALREADY_EXISTS") || msg.includes("6")) {
      return { success: true, skipped: true, reason: "already-sent-or-claimed" };
    }
    throw error;
  }

  const snap = await adminDb.collection("pushTokens").where("active", "==", true).get();
  const tokens = snap.docs
    .map((doc: any) => String((doc.data() || {}).token || ""))
    .filter((token: string) => token.length > 50 && /^[\x20-\x7E]+$/.test(token));

  if (tokens.length === 0) {
    await eventRef.set({
      status: "no_tokens",
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    }, { merge: true });

    // Delivery-only safety: allow the admin alert worker to send later when tokens exist.
    await eventRef.delete().catch(() => undefined);
    return { success: false, tokensCount: 0, reason: "no-active-tokens" };
  }

  const url = input.url || (
    input.invoiceId
      ? `https://admin.alturathkw.shop/?invoice=${encodeURIComponent(input.invoiceId)}`
      : `https://admin.alturathkw.shop/?order=${encodeURIComponent(input.orderId || "")}`
  );

  const isPaymentAlert = String(input.alertType || "").toLowerCase().includes("payment") || String(input.alertType || "").toLowerCase().includes("invoice") || String(input.alertType || "").toLowerCase().includes("paid");
  const alertTypeText = String(input.alertType || "").toLowerCase();
  const shouldRenotifyFinalState =
    alertTypeText.includes("paid") ||
    alertTypeText.includes("captured") ||
    alertTypeText.includes("success") ||
    alertTypeText.includes("failed") ||
    alertTypeText.includes("completed");
  // One payment = one banner on the owner's device.
  // 1) Same tag the admin server uses for the same payment (payment-final-state-<kind>-<id>),
  //    so the admin service worker's tag+stage dedupe drops whichever copy arrives second.
  // 2) Data-only (no `notification` / `webpush.notification`): with those blocks the browser
  //    draws the alert itself AND the service worker draws it again — two banners per send.
  //    The admin server's own pushes are data-only for exactly this reason.
  const paymentTagId = String(input.invoiceId || input.orderId || "");
  const paymentTagKind = input.invoiceId ? "invoice" : "order";
  const notificationTag = (alertTypeText.includes("payment") || alertTypeText.includes("invoice") || alertTypeText.includes("paid")) && paymentTagId
    ? `payment-final-state-${paymentTagKind}-${paymentTagId}`
    : String(input.eventId || `order-push-${Date.now()}`);
  const baseMessage = {
    data: {
      type: "smart_alert",
      alertType: String(input.alertType || "smart_alert"),
      eventId: String(input.eventId || `order-push-${Date.now()}`),
      parentEventId: String(input.eventId || ""),
      notificationTag,
      icon: "/ios-icon-192-v6.png",
      badge: "/ios-icon-192-v6.png",
      renotify: String(Boolean(shouldRenotifyFinalState)),
      requireInteraction: "true",
      url: String(url || "/"),
      click_action: String(url || "/"),
      // Lock-screen text is chosen from alertType plus the few detail fields (id, amount, people), never from caller-supplied title/body.
      title: adminPushText(input.alertType, input.detail).title,
      body: adminPushText(input.alertType, input.detail).body,
      orderId: String(input.orderId || ""),
      invoiceId: String(input.invoiceId || ""),
    },
    webpush: {
      headers: {
        Urgency: "high",
        TTL: isPaymentAlert ? "300" : "900",
      },
      fcmOptions: {
        link: url,
      },
    },
  };

  const tokenBatches: string[][] = [];
  for (let i = 0; i < tokens.length; i += 500) tokenBatches.push(tokens.slice(i, i + 500));

  let batchResponses: any[] = [];
  let response: any;
  try {
    batchResponses = await Promise.all(
      tokenBatches.map(async (batchTokens) => ({
        tokens: batchTokens,
        response: await adminMessaging.sendEachForMulticast({ ...baseMessage, tokens: batchTokens }),
      }))
    );
    response = {
      successCount: batchResponses.reduce((sum, item) => sum + item.response.successCount, 0),
      failureCount: batchResponses.reduce((sum, item) => sum + item.response.failureCount, 0),
      responses: batchResponses.flatMap((item) => item.response.responses),
    };
  } catch (sendError: any) {
    await eventRef.set({
      status: "send_error",
      error: sendError?.message || String(sendError),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    }, { merge: true });

    // Delivery-only safety: do not leave a claimed event blocking the admin alert worker retry.
    await eventRef.delete().catch(() => undefined);
    throw sendError;
  }

  if (response.failureCount > 0) {
    const batch = adminDb.batch();
    let changed = 0;
    batchResponses.forEach(({ tokens: batchTokens, response: batchResponse }) => {
      batchResponse.responses.forEach((resp: any, idx: number) => {
        if (!resp.success) {
          const code = resp.error?.code;
          if (
            code === "messaging/registration-token-not-registered" ||
            code === "messaging/invalid-registration-token"
          ) {
            batch.update(adminDb!.collection("pushTokens").doc(batchTokens[idx]), {
              active: false,
              disabledAt: admin.firestore.FieldValue.serverTimestamp(),
            });
            changed += 1;
          }
        }
      });
    });
    if (changed > 0) {
      void batch.commit().catch((cleanupError: any) => console.warn("[ORDER PUSH CLEANUP]", cleanupError?.message || cleanupError));
    }
  }

  const result = {
    success: true,
    tokensCount: tokens.length,
    successCount: response.successCount,
    failureCount: response.failureCount,
  };

  await eventRef.set({
    status: response.successCount > 0 ? "sent" : "send_failed",
    result,
    sentAt: admin.firestore.FieldValue.serverTimestamp(),
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  }, { merge: true });

  if (response.successCount <= 0) {
    // Delivery-only safety: if FCM accepted nothing, do not block the fallback alert worker.
    await eventRef.delete().catch(() => undefined);
  }

  return result;
}


function normalizePaymentLookupId(value: any): string {
  if (value === undefined || value === null) return "";
  let text = String(value).trim();
  if (!text) return "";
  try { text = decodeURIComponent(text); } catch {}
  if (text.includes("?")) text = text.split("?")[0];
  return text.trim().toUpperCase();
}

function paymentRecordMatches(record: any, targetId: any): boolean {
  const target = normalizePaymentLookupId(targetId);
  if (!record || !target) return false;
  const fields = [
    record.id,
    record.orderId,
    record.order_id,
    record.orderNumber,
    record.invoiceId,
    record.invoice_id,
    record.invoiceNo,
    record.invoiceNumber,
    record.paymentId,
    record.payment_id,
    record.referenceId,
    record.trackId,
    record.TrackID,
  ];
  const candidates = fields.map(normalizePaymentLookupId).filter(Boolean);
  return candidates.some((candidate) =>
    candidate === target ||
    candidate.replace(/[^A-Z0-9]/g, "") === target.replace(/[^A-Z0-9]/g, "")
  );
}

async function syncRootPaymentDocsFast(orderId: string, isSuccess: boolean, providerData: any) {
  if (!adminDb || !orderId) return;
  const cleanId = normalizePaymentLookupId(orderId);
  if (!cleanId) return;

  const now = admin.firestore.FieldValue.serverTimestamp();
  const patch: any = isSuccess
    ? {
        status: "تم الدفع بنجاح",
        paymentStatus: "paid",
        payment_status: "paid",
        paid: true,
        failed: false,
        canPay: false,
        paidAt: now,
        paymentUpdatedAt: now,
        updatedAt: now,
      }
    : {
        status: "فشل في عملية الدفع",
        paymentStatus: "failed",
        payment_status: "failed",
        failed: true,
        paid: false,
        canPay: true,
        failedAt: now,
        paymentUpdatedAt: now,
        updatedAt: now,
      };

  const transactionId = providerData?.reference?.id || providerData?.TrackID || providerData?.order_id || providerData?.track_id || "";
  if (transactionId) {
    patch.transactionId = transactionId;
    patch.paymentId = transactionId;
    patch.payment_id = transactionId;
  }

  const updateIfExists = async (ref: any) => {
    const snap = await ref.get();
    if (!snap.exists) return;
    const current = snap.data() || {};
    if (!isSuccess && (current.paymentStatus === "paid" || String(current.status || "").includes("تم الدفع"))) return;
    await ref.set(patch, { merge: true });
  };

  try {
    await Promise.all([
      updateIfExists(adminDb.collection("orders").doc(cleanId)),
      updateIfExists(adminDb.collection("invoices").doc(cleanId)),
      adminDb.collection("orders").where("linkedInvoiceId", "==", cleanId).limit(20).get().then((snap: any) =>
        Promise.all(snap.docs.map((docSnap: any) => updateIfExists(docSnap.ref)))
      ),
      adminDb.collection("invoices").where("linkedOrderId", "==", cleanId).limit(20).get().then((snap: any) =>
        Promise.all(snap.docs.map((docSnap: any) => updateIfExists(docSnap.ref)))
      ),
    ]);
  } catch (error: any) {
    console.warn("[PAYMENT_UPDATE] Fast root payment sync skipped:", error?.message || String(error));
  }
}

// A success claim (return URL or webhook) is only believed once UPayments confirms it.
// Free orders (server-side total of 0) need no gateway. See src/lib/upaymentsVerify.ts.
function upaymentsApiKeyForVerification(): { apiKey: string; sandbox: boolean } {
  let key = String(process.env.UPAYMENTS_API_KEY || "").replace(/[^\x20-\x7E]/g, "").trim();
  if (key.toLowerCase().startsWith("bearer ")) key = key.substring(7).trim();
  else if (key.toLowerCase().startsWith("token ")) key = key.substring(6).trim();
  const sandbox =
    String(process.env.UPAYMENTS_MODE || "").toLowerCase() === "sandbox" ||
    String(process.env.UPAYMENTS_ENV || "").toLowerCase() === "sandbox" ||
    key.toLowerCase().includes("sandbox") ||
    key.startsWith("test_");
  return { apiKey: key, sandbox };
}

// Every issued invoice also has its own document. A payment must still find its invoice when the
// shared lists cannot be read.
async function loadOwnPaymentDocument(baseId: string): Promise<any | null> {
  if (!adminDb || !/^(INV|ORD)-[A-Z0-9-]{1,80}$/.test(baseId)) return null;
  for (const name of ["invoices", "orders"]) {
    const snap = await adminDb.collection(name).doc(baseId).get();
    if (snap?.exists) return { id: baseId, ...(snap.data() || {}) };
  }
  return null;
}

// A payment UPayments has just announced may not be answerable at once (busy, or a dropped
// connection). The announcement comes only once, so ask again before letting it go.
const paymentConfirmRetryMs = () => (process.env.VITEST ? [1, 1] : [2_000, 6_000]);
async function confirmAnnouncedPayment(orderId: string, splitId: string, claim: any): Promise<PaymentVerdict> {
  let verdict = await verifyGatewaySuccess(orderId, splitId, claim);
  for (const wait of paymentConfirmRetryMs()) {
    if (verdict !== "unknown") return verdict;
    await new Promise((resolve) => setTimeout(resolve, wait));
    verdict = await verifyGatewaySuccess(orderId, splitId, claim);
  }
  if (verdict === "unknown") {
    console.error(`[PAYMENT_VERIFY] ${orderId}: announced as paid but could not be confirmed; track_id ${cleanGatewayId(claim?.track_id) || "missing"}`);
  }
  return verdict;
}

export async function verifyGatewaySuccess(
  orderId: string,
  splitId: string,
  gatewayParams: any,
  verify: typeof verifyUPaymentsPayment = verifyUPaymentsPayment,
): Promise<PaymentVerdict> {
  try {
    let baseId = String(orderId || "").toUpperCase();
    let sId = String(splitId || "");
    if (baseId.includes("-S-")) {
      const parts = String(orderId).split("-S-");
      baseId = parts[0].toUpperCase();
      if (!sId) sId = parts[parts.length - 1];
    }
    const d = await getAppDataRef();
    const data = d.data() || {};
    const record = [...(data.orders || []), ...(data.invoices || [])].find((o: any) => paymentRecordMatches(o, baseId))
      || await loadOwnPaymentDocument(baseId);
    if (!record) {
      console.error(`[PAYMENT_VERIFY] ${baseId}: no order or invoice found; the payment cannot be matched`);
      return "unknown";
    }

    const p = gatewayParams || {};
    const candidates: unknown[] = [
      p.track_id, p.trackId, p.TrackID, p.payment_id, p.paymentId, p.PaymentID, p.tran_id, p.transaction_id,
      p?.transaction?.track_id, p?.data?.transaction?.track_id,
    ];
    const expectedRefs: unknown[] = [];
    let expectedAmount: number | null = null;

    if (sId) {
      const split = (record.splitPayments || []).find((sp: any) => String(sp.id || "").toUpperCase() === sId.toUpperCase() || String(sp.id || "").toUpperCase().endsWith(sId.toUpperCase()));
      if (!split) return "unknown";
      expectedRefs.push(split.id, sId, `${baseId}-S-${sId}`);
      candidates.push(split.id, split.paymentId);
      const amt = Number(split.amount);
      expectedAmount = Number.isFinite(amt) ? amt : null;
    } else {
      const total = Number(record.total ?? record.totalAmount ?? record.finalTotal);
      const due = Number(record.lastPaymentAmount);
      // Free order: the server's own total is zero, so there is nothing to collect.
      if (Number.isFinite(total) && total <= 0.001 && (!Number.isFinite(due) || due <= 0.001)) return "paid";
      expectedRefs.push(record.id, baseId, record.paymentId);
      candidates.push(record.paymentId);
      expectedAmount = Number.isFinite(due) && due > 0 ? due : null;
    }

    const { apiKey, sandbox } = upaymentsApiKeyForVerification();
    const verdict = await verify({ candidates, expectedRefs, expectedAmount, apiKey, sandbox });
    if (verdict !== "paid") {
      console.warn(`[PAYMENT_VERIFY] ${baseId}${sId ? ` split ${sId}` : ""}: gateway verdict ${verdict}; ids tried: ${candidates.map(cleanGatewayId).filter(Boolean).length}`);
    }
    return verdict;
  } catch (error: any) {
    console.error("[PAYMENT_VERIFY] verification error:", error?.message || error);
    return "unknown";
  }
}

async function handlePaymentUpdate(orderId: string, splitId: string, isSuccess: boolean, providerData: any) {
  console.log(`[PAYMENT_UPDATE] Processing Order:${orderId} Split:${splitId} Success:${isSuccess}`);
  const directPushes: any[] = [];
  const fastOrderId = String(orderId || "").includes("-S-")
    ? String(orderId || "").split("-S-")[0]
    : String(orderId || "");
  if (!splitId && !String(orderId || "").includes("-S-")) {
    void syncRootPaymentDocsFast(fastOrderId, isSuccess, providerData);
  }
  
  const ok = await updateAppDataAtomically((appData) => {
      let orders = [...(appData.orders || [])];
      let invoices = [...(appData.invoices || [])];
      let customers = [...(appData.customers || [])];
      
      let baseId = String(orderId).toUpperCase();
      let sId = splitId;
      let isSplit = !!sId;
      
      if (baseId.includes("-S-")) {
        isSplit = true;
        const parts = baseId.split("-S-");
        baseId = parts[0];
        if (!sId) sId = parts[1];
      }

      const oIdxTermCheck = orders.findIndex((o: any) => paymentRecordMatches(o, baseId));
      if (oIdxTermCheck !== -1) {
         const currentStatusRaw = String(orders[oIdxTermCheck].status || "").toLowerCase();
         const terminalStates = ["ملغي", "cancelled", "تم التوصيل", "delivered", "مرفوض", "rejected"];
         if (terminalStates.some(state => currentStatusRaw.includes(state))) {
             console.log(`[PAYMENT_UPDATE] Ignoring update (including split) for terminal order ${baseId}`);
             return null;
         }
      }

      let updated = false;

      // Handle Orders
      const oIdx = orders.findIndex((o: any) => paymentRecordMatches(o, baseId));
      if (oIdx !== -1) {
        if (isSplit) {
          if (!orders[oIdx].splitPayments) orders[oIdx].splitPayments = [];
          const sIdx = orders[oIdx].splitPayments.findIndex((s: any) => {
            const sid = String(s.id).toUpperCase();
            const target = String(sId).toUpperCase();
            return sid === target || sid === `S-${target}` || target.includes(sid);
          });
          
          if (sIdx !== -1) {
            const currentStatus = String(orders[oIdx].splitPayments[sIdx].status || "").toLowerCase();
            if (isSuccess && currentStatus !== "paid") {
              orders[oIdx].splitPayments[sIdx].status = "paid";
              orders[oIdx].splitPayments[sIdx].paymentId = providerData?.reference?.id || providerData?.TrackID || "upayments_auth";
              orders[oIdx].splitPayments[sIdx].datePaid = new Date().toISOString();
              
              // Update customer totalSpent
              const cPhone = cleanPhone(orders[oIdx].splitPayments[sIdx].phone);
              if (cPhone) {
                const custIdx = customers.findIndex((c: any) => cleanPhone(c.phone) === cPhone);
                if (custIdx !== -1) {
                  customers[custIdx].totalSpent = (Number(customers[custIdx].totalSpent) || 0) + (Number(orders[oIdx].splitPayments[sIdx].amount) || 0);
                  customers[custIdx].lastUpdated = new Date().toISOString();
                } else {
                  customers.push({
                    id: "CUST-" + Date.now().toString(36),
                    name: orders[oIdx].splitPayments[sIdx].name || "صديق عميل",
                    phone: orders[oIdx].splitPayments[sIdx].phone,
                    createdAt: new Date().toISOString(),
                    totalSpent: Number(orders[oIdx].splitPayments[sIdx].amount) || 0,
                    loyaltyPoints: 0,
                  });
                }
              }
              
              // Check if order fully paid
              const splitSummary = calculateSplitPaymentSummary(orders[oIdx]);
              orders[oIdx].paidAmount = splitSummary.paidAmount;
              orders[oIdx].remainingAmount = splitSummary.remainingAmount;

              if (splitSummary.isFullyPaid) {
                orders[oIdx].status = "تم الدفع بنجاح";
                orders[oIdx].paymentStatus = "paid";
                orders[oIdx].paidAt = new Date().toISOString();
                directPushes.push({
                  eventId: `safe-worker-qatia-completed-${orders[oIdx].id}`,
                  ...adminPushText("qatia_completed"),
                  alertType: "qatia_completed",
                  orderId: orders[oIdx].id,
                  detail: { id: orders[oIdx].id, amount: splitSummary.paidAmount, people: (orders[oIdx].splitPayments || []).filter((x: any) => x?.status === "paid").length },
                });
                
                // Distribute points ONLY when fully paid
                orders[oIdx].splitPayments.filter((s: any) => s.status === "paid").forEach((p: any) => {
                  const cp = cleanPhone(p.phone);
                  const eIdx = customers.findIndex(c => cleanPhone(c.phone) === cp);
                  if (eIdx !== -1) {
                    customers[eIdx].loyaltyPoints = (Number(customers[eIdx].loyaltyPoints) || 0) + (Number(p.amount) || 0);
                  }
                });
              } else {
                orders[oIdx].status = "بانتظار اكتمال القطية";
                orders[oIdx].paymentStatus = "partial";
              }
              updated = true;
            } else if (!isSuccess && currentStatus !== "paid") {
              orders[oIdx].splitPayments[sIdx].status = "failed";
              updated = true;
            }
          }
        } else {
          // Regular Order
          const currentStatus = orders[oIdx].status;
          if (isSuccess) {
            if (orders[oIdx].paymentStatus !== "paid") {
              orders[oIdx].status = "تم الدفع بنجاح";
              orders[oIdx].paymentStatus = "paid";
              orders[oIdx].paidAt = new Date().toISOString();
              orders[oIdx].transactionId = providerData?.reference?.id || providerData?.TrackID || "upayments_auth";
              directPushes.push({
                eventId: `safe-worker-payment-paid-${orders[oIdx].id}`,
                ...adminPushText("payment_paid"),
                alertType: "payment_paid",
                orderId: orders[oIdx].id,
                detail: { id: orders[oIdx].id, amount: orders[oIdx].total },
              });
              
              // Loyalty points
              const cPhone = cleanPhone(orders[oIdx].customerPhone);
              if (cPhone) {
                const custIdx = customers.findIndex(c => cleanPhone(c.phone) === cPhone);
                if (custIdx !== -1) {
                   const amount = Number(orders[oIdx].total) || 0;
                   customers[custIdx].totalSpent = (Number(customers[custIdx].totalSpent) || 0) + amount;
                   customers[custIdx].loyaltyPoints = (Number(customers[custIdx].loyaltyPoints) || 0) + amount;
                   customers[custIdx].lastUpdated = new Date().toISOString();
                }
              }
              updated = true;
            }
          } else if (currentStatus === "جديد" || currentStatus === "بانتظار الدفع") {
             orders[oIdx].status = "فشل في عملية الدفع";
             orders[oIdx].paymentStatus = "failed";
             directPushes.push({
               eventId: `safe-worker-payment-failed-${orders[oIdx].id}`,
               ...adminPushText("payment_failed"),
               alertType: "payment_failed",
               orderId: orders[oIdx].id,
               detail: { id: orders[oIdx].id, amount: orders[oIdx].total },
             });
             updated = true;
          }
        }
      }

      // Handle Invoices
      invoices.forEach((inv: any) => {
        if (paymentRecordMatches(inv, baseId)) {
          if (isSuccess && inv.paymentStatus !== "paid") {
            inv.status = "تم الدفع بنجاح";
            inv.paymentStatus = "paid";
            inv.paidAt = new Date().toISOString();
            inv.paymentUpdatedAt = new Date().toISOString();
            inv.transactionId = providerData?.reference?.id || providerData?.TrackID || providerData?.order_id || "upayments_auth";
            directPushes.push({
              eventId: `safe-worker-invoice-paid-${inv.id}`,
              ...adminPushText("invoice_paid"),
              alertType: "invoice_paid",
              invoiceId: inv.id,
              detail: { id: inv.id, amount: inv.totalAmount ?? inv.total ?? inv.amount },
            });
            updated = true;
          } else if (!isSuccess && (inv.status === "جديد" || inv.status === "بانتظار الدفع")) {
            inv.status = "فشل في عملية الدفع";
            inv.paymentStatus = "failed";
            inv.paymentUpdatedAt = new Date().toISOString();
            inv.transactionId = providerData?.reference?.id || providerData?.TrackID || providerData?.order_id || "upayments_auth";
            directPushes.push({
              eventId: `safe-worker-invoice-failed-${inv.id}`,
              ...adminPushText("invoice_payment_failed"),
              alertType: "invoice_payment_failed",
              invoiceId: inv.id,
              detail: { id: inv.id, amount: inv.totalAmount ?? inv.total ?? inv.amount },
            });
            updated = true;
          }
        }
      });

      if (updated) {
        return { orders, invoices, customers };
      }
      return null;
  }, ["orders", "invoices", "customers"]);

  if (ok) {
    _appDataCache = null;
    _appDataCacheTime = 0;
    clearSharedDataCaches();
    if (directPushes.length > 0) {
      void Promise.allSettled(
        directPushes.map(async (push) => {
          try {
            const result = await sendAdminPushDirectOnce(push);
            console.log(`[PAYMENT_UPDATE] Direct admin push ${push.eventId}:`, JSON.stringify(result));
          } catch (pushError: any) {
            console.warn(`[PAYMENT_UPDATE] Direct admin push failed ${push.eventId}:`, pushError?.message || String(pushError));
          }
        }),
      );
    }
    console.log(`[PAYMENT_UPDATE] Successfully processed Order:${orderId}`);
  } else {
    console.error(`[PAYMENT_UPDATE] Concurrency error or logical failure for Order:${orderId}`);
  }
}


export async function getAppDataRef() {
  const data = await getAppData();
  return {
    exists: () => true,
    data: () => data
  };
}

// Helper to clean phone numbers
function cleanPhone(phone) {
  if (!phone) return "";
  let cleaned = String(phone).replace(/\D/g, "");

  // Remove leading zeros
  cleaned = cleaned.replace(/^0+/, "");

  // If it starts with 965 and is longer than 8 digits, it's a full country code
  if (cleaned.startsWith("965") && cleaned.length > 8) {
    cleaned = cleaned.slice(3);
  }

  // Kuwait numbers are 8 digits. Take the last 8 digits available to be safe.
  if (cleaned.length >= 8) {
    return cleaned.slice(-8);
  }
  return cleaned;
}

// The admin app mirrors newly issued invoices into the top-level `invoices`
// collection so they remain durable while the large shared invoice shard saves.
// Tracking must read that mirror too; otherwise a perfectly valid fresh invoice
// can exist in Admin but be absent from the customer's tracking screen until the
// shared shard catches up. This is READ-ONLY tracking logic and does not touch
// payment, webhook, notification or invoice creation flows.
function getTrackingPhoneCandidates(phone: any): string[] {
  const raw = String(phone || "").trim();
  const clean = cleanPhone(raw);
  if (!clean) return [];
  return Array.from(new Set([raw, clean, `965${clean}`, `+965${clean}`].filter(Boolean)));
}

function getTrackingInvoiceIdCandidates(orderId: any): string[] {
  let raw = String(orderId || "").trim().toUpperCase();
  if (!raw) return [];
  if (raw.startsWith("#")) raw = raw.slice(1);
  if (raw.includes("-S-")) raw = raw.split("-S-")[0];

  const ids = new Set<string>([raw]);
  const digitsOnly = raw.replace(/[^0-9]/g, "");
  if (/^\d{3,}$/.test(raw)) {
    ids.add(`INV-${raw}`);
    ids.add(`ORD-${raw}`);
  } else if (raw.startsWith("INV-") && digitsOnly) {
    ids.add(`ORD-${digitsOnly}`);
  } else if (raw.startsWith("ORD-") && digitsOnly) {
    ids.add(`INV-${digitsOnly}`);
  }
  return Array.from(ids);
}

function trackingDocTimestamp(value: any): number {
  const raw = value?.updatedAt || value?.issuedAt || value?.createdAt || value?.date || 0;
  if (raw && typeof raw?.toDate === "function") {
    try { return raw.toDate().getTime(); } catch {}
  }
  const parsed = new Date(raw || 0).getTime();
  return Number.isFinite(parsed) ? parsed : 0;
}

async function loadMirroredInvoicesForTracking(
  phone: any,
  orderId: any,
  customerIds: any[] = [],
): Promise<any[]> {
  const found = new Map<string, any>();
  const phoneCandidates = getTrackingPhoneCandidates(phone);
  const idCandidates = getTrackingInvoiceIdCandidates(orderId);
  const safeCustomerIds = Array.from(new Set((customerIds || []).map((id) => String(id || "").trim()).filter(Boolean))).slice(0, 8);
  // When the customer profile is already known, customerId is the strongest lookup
  // and avoids repeated country-code variants on every 3s tracking refresh. Keep one
  // normalized-phone query as a safety net for invoices that predate customerId.
  const phoneLookupCandidates = safeCustomerIds.length > 0
    ? [cleanPhone(phone)].filter(Boolean)
    : phoneCandidates;

  const addDocData = (data: any, fallbackId = "") => {
    if (!data || typeof data !== "object") return;
    const normalized = { ...data };
    if (!normalized.id && fallbackId) normalized.id = fallbackId;
    const key = String(normalized.invoiceId || normalized.id || fallbackId || "").trim().toUpperCase();
    if (!key) return;
    const previous = found.get(key);
    if (!previous || trackingDocTimestamp(normalized) >= trackingDocTimestamp(previous)) {
      found.set(key, normalized);
    }
  };

  const consumeAdminSnapshot = (snap: any) => {
    if (!snap) return;
    if (Array.isArray(snap.docs)) {
      snap.docs.forEach((docSnap: any) => addDocData(docSnap.data?.(), docSnap.id));
      return;
    }
    if (snap.exists) addDocData(snap.data?.(), snap.id);
  };

  if (adminDb) {
    try {
      const ref = adminDb.collection("invoices");
      const reads: Promise<any>[] = [];
      idCandidates.forEach((id) => reads.push(ref.doc(id).get()));
      phoneLookupCandidates.forEach((candidate) => {
        reads.push(ref.where("customerPhone", "==", candidate).limit(100).get());
      });
      safeCustomerIds.forEach((customerId) => {
        reads.push(ref.where("customerId", "==", customerId).limit(100).get());
      });

      const results = await Promise.allSettled(reads);
      results.forEach((result) => {
        if (result.status === "fulfilled") consumeAdminSnapshot(result.value);
      });
      const adminReadFailed = results.some((result) => result.status === "rejected");
      if (found.size > 0 || !adminReadFailed) return Array.from(found.values());
    } catch (error) {
      handleAdminDbError(error, "loadMirroredInvoicesForTracking");
    }
  }

  // Client SDK fallback for deployments where the Admin SDK does not have a
  // credential/role. Firestore rules already permit the same reads used by the
  // rest of this server.
  try {
    const reads: Promise<any>[] = [];
    idCandidates.forEach((id) => reads.push(getDoc(doc(db, "invoices", id))));
    phoneLookupCandidates.forEach((candidate) => {
      reads.push(getDocs(query(collection(db, "invoices"), where("customerPhone", "==", candidate), limit(100))));
    });
    safeCustomerIds.forEach((customerId) => {
      reads.push(getDocs(query(collection(db, "invoices"), where("customerId", "==", customerId), limit(100))));
    });

    const results = await Promise.allSettled(reads);
    results.forEach((result) => {
      if (result.status !== "fulfilled") return;
      const snap: any = result.value;
      if (Array.isArray(snap?.docs)) {
        snap.docs.forEach((docSnap: any) => addDocData(docSnap.data?.(), docSnap.id));
      } else if (snap?.exists?.()) {
        addDocData(snap.data?.(), snap.id);
      }
    });
  } catch (error) {
    console.warn("[TRACKING] Mirrored invoice fallback read skipped:", error);
  }

  return Array.from(found.values());
}

// Some Firestore docs store array fields (squads[].membersList, customers[].squadIds,
// customers[].diwaniyaMemberships, ...) as a JSON string ('[{...}]'), as a map keyed by
// index instead of an array, or as the char-by-char spread of a JSON string
// ({"0":"[","1":"{",...} / ["[","{",...]) left behind by `{...str}` / `[...str]` on a
// stringified value. Reading them with `Array.isArray(x) ? [...x] : []` silently RESETS
// the field to [] and the next atomic write persists the wipe. Always recover through
// these helpers instead of testing Array.isArray directly.
function reassembleCharSplitJson(values: any[]): any[] | null {
  // ["[", "\"", "2", "\"", "]"] -> ["2"] (guarded so legit id arrays like ["2"] pass through)
  if (values.length < 2 || !values.every((ch) => typeof ch === "string" && ch.length === 1)) return null;
  const joined = values.join("").trim();
  if (!joined.startsWith("[") && !joined.startsWith("{")) return null;
  try {
    const parsed = JSON.parse(joined);
    if (Array.isArray(parsed)) return parsed;
    if (parsed && typeof parsed === "object") return Object.values(parsed);
  } catch {}
  return null;
}

function toArray(val: any): any[] {
  for (let i = 0; i < 2 && typeof val === "string"; i++) {
    try { val = JSON.parse(val); } catch { return []; }
  }
  if (Array.isArray(val)) return reassembleCharSplitJson(val) ?? [...val];
  if (val && typeof val === "object") {
    const values = Object.values(val);
    return reassembleCharSplitJson(values) ?? values;
  }
  return [];
}

function toMembersArray(val: any): any[] {
  return toArray(val).filter((m: any) => m && typeof m === "object");
}

// Same recovery for object fields (squads[].location): parse JSON strings and strip or
// reassemble char-spread junk keys ({"0":"{","1":"\"",...}) so `{...location}` cannot
// keep persisting them.
function toPlainObject(val: any): any {
  for (let i = 0; i < 2 && typeof val === "string"; i++) {
    try { val = JSON.parse(val); } catch { return {}; }
  }
  if (!val || typeof val !== "object" || Array.isArray(val)) return {};
  const charKeys = Object.keys(val).filter((k) => /^\d+$/.test(k) && typeof val[k] === "string" && val[k].length === 1);
  if (!charKeys.length) return val;
  const rest: any = {};
  for (const [k, v] of Object.entries(val)) {
    if (!charKeys.includes(k)) rest[k] = v;
  }
  const joined = charKeys.sort((a, b) => Number(a) - Number(b)).map((k) => val[k]).join("");
  try {
    const parsed = JSON.parse(joined);
    // Explicit keys (set after the corruption) win over reassembled ones.
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return { ...parsed, ...rest };
  } catch {}
  return rest;
}

function makeDiwaniyaNotification(input: any) {
  const now = new Date().toISOString();
  return {
    id: "DN-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 7),
    type: input.type || "diwaniya",
    squadId: input.squadId ? String(input.squadId) : "",
    squadName: input.squadName || "",
    toPhone: cleanPhone(input.toPhone || ""),
    fromPhone: cleanPhone(input.fromPhone || ""),
    fromName: input.fromName || "",
    title: input.title || "تنبيه من الديوانية",
    message: input.message || "",
    meta: input.meta || {},
    createdAt: now,
    readAt: null
  };
}

function pushDiwaniyaNotification(list: any[], input: any) {
  const n = makeDiwaniyaNotification(input);
  if (!n.toPhone) return list;
  return [n, ...(Array.isArray(list) ? list : [])].slice(0, 300);
}

function pushDiwaniyaNotifications(list: any[], inputs: any[]) {
  return (inputs || []).reduce((acc, item) => pushDiwaniyaNotification(acc, item), Array.isArray(list) ? list : []);
}

const IMPORTANT_DIWANIYA_PUSH_TYPES = new Set([
  "join_request",
  "presence_in",
  "qatya_request",
  "wobble_alert",
  "roulette_result",
]);

function normalizePushUrl(url: any) {
  const value = String(url || "").trim();
  if (!value) return "/";
  if (value.startsWith("http")) return value;
  return value.startsWith("/") ? value : `/${value}`;
}

// ═══ Direct APNs for the native iOS app ═══════════════════════════════════════
// The device token from the native shell is an APNs token (hex), not an FCM token, so it
// is sent over HTTP/2 with the .p8 key. Env: APNS_KEY_P8 (accepts \n), APNS_KEY_ID,
// APNS_TEAM_ID, APNS_BUNDLE_ID (default com.dralfailakawi.alturath),
// APNS_ENV = production | sandbox (default production = TestFlight / App Store).
const apnsBase64Url = (input: Buffer | string) =>
  Buffer.from(input).toString("base64").replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
let apnsJwtCache: { jwt: string; issuedAt: number } | null = null;
function getApnsJwt(): string | null {
  const key = String(process.env.APNS_KEY_P8 || "").replace(/\\n/g, "\n").trim();
  const keyId = String(process.env.APNS_KEY_ID || "").trim();
  const teamId = String(process.env.APNS_TEAM_ID || "").trim();
  if (!key || !keyId || !teamId) return null;
  const nowSec = Math.floor(Date.now() / 1000);
  if (apnsJwtCache && nowSec - apnsJwtCache.issuedAt < 40 * 60) return apnsJwtCache.jwt;
  const header = apnsBase64Url(JSON.stringify({ alg: "ES256", kid: keyId }));
  const claims = apnsBase64Url(JSON.stringify({ iss: teamId, iat: nowSec }));
  const signature = nodeCrypto.sign("sha256", Buffer.from(`${header}.${claims}`), { key, dsaEncoding: "ieee-p1363" });
  const jwt = `${header}.${claims}.${apnsBase64Url(signature)}`;
  apnsJwtCache = { jwt, issuedAt: nowSec };
  return jwt;
}

async function sendApnsToToken(
  deviceToken: string,
  title: string,
  body: string,
  data: Record<string, string> = {},
): Promise<{ sent: boolean; dead?: boolean; reason?: string }> {
  const jwt = getApnsJwt();
  if (!jwt || !deviceToken) return { sent: false, reason: "APNS_NOT_CONFIGURED" };
  const topic = process.env.APNS_BUNDLE_ID || "com.dralfailakawi.alturath";
  const host = process.env.APNS_ENV === "sandbox" ? "https://api.sandbox.push.apple.com" : "https://api.push.apple.com";
  const payload = JSON.stringify({
    aps: { alert: { title, body }, sound: "default", category: pushCategory(data.type), "thread-id": String(data.type || "diwaniya") },
    ...data,
  });
  return new Promise((resolve) => {
    let settled = false;
    const finish = (r: { sent: boolean; dead?: boolean; reason?: string }) => {
      if (settled) return;
      settled = true;
      try { client.close(); } catch {}
      resolve(r);
    };
    const client = nodeHttp2.connect(host);
    client.on("error", (e) => finish({ sent: false, reason: `APNS_CONN ${e.message}` }));
    const timer = setTimeout(() => finish({ sent: false, reason: "APNS_TIMEOUT" }), 15000);
    const req = client.request({
      ":method": "POST",
      ":path": `/3/device/${deviceToken}`,
      authorization: `bearer ${jwt}`,
      "apns-topic": topic,
      "apns-push-type": "alert",
      "apns-priority": "10",
      "apns-expiration": String(Math.floor(Date.now() / 1000) + 600),
      "content-type": "application/json",
    });
    let status = 0;
    let text = "";
    req.on("response", (h) => { status = Number(h[":status"] || 0); });
    req.setEncoding("utf8");
    req.on("data", (c) => (text += c));
    req.on("end", () => {
      clearTimeout(timer);
      if (status === 200) return finish({ sent: true });
      let reason = "";
      try { reason = String(JSON.parse(text).reason || ""); } catch { reason = text.slice(0, 120); }
      const dead = status === 410 || /BadDeviceToken|Unregistered|DeviceTokenNotForTopic/i.test(reason);
      finish({ sent: false, dead, reason: `APNS_${status} ${reason}` });
    });
    req.on("error", (e) => finish({ sent: false, reason: `APNS_REQ ${e.message}` }));
    req.end(payload);
  });
}

// ActivityKit uses a distinct APNs topic and payload from alert notifications.
// Only the status fields rendered by OrderLiveState are sent (liveActivityAps); customer data is never included.
async function sendActivityKitPush(
  deviceToken: string,
  aps: Record<string, unknown>,
  priority: 5 | 10 = 10,
): Promise<{ sent: boolean; dead?: boolean; reason?: string }> {
  const jwt = getApnsJwt();
  if (!jwt || !deviceToken) return { sent: false, reason: "APNS_NOT_CONFIGURED" };
  const topic = `${process.env.APNS_BUNDLE_ID || "com.dralfailakawi.alturath"}.push-type.liveactivity`;
  const host = process.env.APNS_ENV === "sandbox" ? "https://api.sandbox.push.apple.com" : "https://api.push.apple.com";
  const payload = JSON.stringify({ aps });
  return new Promise((resolve) => {
    let settled = false;
    const finish = (result: { sent: boolean; dead?: boolean; reason?: string }) => {
      if (settled) return;
      settled = true;
      try { client.close(); } catch {}
      resolve(result);
    };
    const client = nodeHttp2.connect(host);
    client.on("error", (error) => finish({ sent: false, reason: `APNS_CONN ${error.message}` }));
    const timer = setTimeout(() => finish({ sent: false, reason: "APNS_TIMEOUT" }), 15000);
    const req = client.request({
      ":method": "POST", ":path": `/3/device/${deviceToken}`,
      authorization: `bearer ${jwt}`, "apns-topic": topic,
      "apns-push-type": "liveactivity", "apns-priority": String(priority),
      // A start is worth delivering late (a phone briefly offline); an update is replaced by the next one.
      "apns-expiration": aps.event === "update" ? "0" : String(Math.floor(Date.now() / 1000) + 3600), "content-type": "application/json",
    });
    let status = 0;
    let text = "";
    req.on("response", (headers) => { status = Number(headers[":status"] || 0); });
    req.setEncoding("utf8");
    req.on("data", (chunk) => { text += chunk; });
    req.on("end", () => {
      clearTimeout(timer);
      if (status === 200) return finish({ sent: true });
      let reason = "";
      try { reason = String(JSON.parse(text).reason || ""); } catch { reason = text.slice(0, 120); }
      finish({ sent: false, dead: status === 410 || /BadDeviceToken|Unregistered|DeviceTokenNotForTopic/i.test(reason), reason: `APNS_${status} ${reason}` });
    });
    req.on("error", (error) => { clearTimeout(timer); finish({ sent: false, reason: `APNS_REQ ${error.message}` }); });
    req.end(payload);
  });
}

function orderBelongsToPhone(order: any, phone: string) {
  const owner = cleanPhone(order?.customerPhone || order?.phone || order?.address?.phone || "");
  if (owner === phone) return true;
  const splits = [...(Array.isArray(order?.splitPayments) ? order.splitPayments : []), ...(Array.isArray(order?.splitParticipants) ? order.splitParticipants : [])];
  return splits.some((participant: any) => cleanPhone(participant?.phone || "") === phone);
}

// The watcher's latest good orders snapshot. Registrations look the order up here instead of loading app data per call.
let orderLiveOrdersSnapshot: any[] | null = null;
let orderLiveOrdersSnapshotAt = 0;
let orderLiveOrdersRefresh: Promise<void> | null = null;
let orderLiveOrdersRefreshAt = 0;

async function readLiveShardStrict(key: "orders" | "invoices"): Promise<any[] | null> {
  if (!adminDb) return null;
  const read = await readShard(key, adminShardReader());
  return read.exists ? read.value : null;
}
const readOrdersShardStrict = () => readLiveShardStrict("orders");

// A paid order is moved from the orders to the invoices (PATCH /api/admin/orders/:id/pay), so an order that is no longer
// among the orders is looked for there before anything is concluded. Read at most once a minute; null = the read failed.
let orderLiveInvoices: { records: any[] | null; at: number } | null = null;
let orderLiveInvoicesRead: Promise<any[] | null> | null = null;
function loadOrderLiveInvoices(): Promise<any[] | null> {
  if (orderLiveInvoices && Date.now() - orderLiveInvoices.at < 60_000) return Promise.resolve(orderLiveInvoices.records);
  orderLiveInvoicesRead ??= readLiveShardStrict("invoices")
    .catch((error) => { console.warn("[OrderLive] invoices read failed:", error); return null; })
    .then((records) => {
      // A failed read is remembered only briefly, and never as "no invoices".
      orderLiveInvoices = { records, at: records ? Date.now() : Date.now() - 50_000 };
      orderLiveInvoicesRead = null;
      return records;
    });
  return orderLiveInvoicesRead;
}

async function findOrderForLiveActivity(orderId: string) {
  const lookup = () => orderLiveOrdersSnapshot?.find((candidate: any) => String(candidate?.id || "") === orderId);
  const known = lookup();
  if (known) return known;
  // Not in the snapshot (a brand-new order, or the watcher has not answered yet): one shared shard read, at most every 5 s.
  if (!orderLiveOrdersRefresh && Date.now() - orderLiveOrdersRefreshAt > 5000) {
    orderLiveOrdersRefreshAt = Date.now();
    orderLiveOrdersRefresh = readOrdersShardStrict()
      .then((orders) => { if (isUsableOrdersRead(orders)) { orderLiveOrdersSnapshot = orders; orderLiveOrdersSnapshotAt = Date.now(); } })
      .catch((error) => console.warn("[OrderLive] orders read failed:", error))
      .finally(() => { orderLiveOrdersRefresh = null; });
  }
  if (orderLiveOrdersRefresh) await orderLiveOrdersRefresh;
  // No readable orders at all is an outage (503, the app retries), not "this order does not exist".
  if (!orderLiveOrdersSnapshot) throw new Error("LIVE_ACTIVITY_STORAGE_UNAVAILABLE");
  return lookup() ?? findLiveRecord(await loadOrderLiveInvoices(), orderId);
}

// Failed ownership checks per caller + phone and per caller, and accepted registrations per order (all in memory, per
// instance). Both failure budgets are looked at only once the ownership check has FAILED, so a valid phone + order pair
// is never refused because of what anyone else (same phone, same CGNAT address, same Hosting edge) sent.
// Keys: `caller.address` (unforgeable last public hop) for the per-caller limit, `caller.pair` only as a finer extra
// bucket, and the order id so guessing phones against one known order is capped whatever the address.
const orderLiveFailedChecks = new WindowBudget(10);
const orderLiveFailedCallers = new WindowBudget(60);
const orderLiveFailedOrders = new WindowBudget(30);
const orderLiveOrderWrites = new WindowBudget(MAX_LIVE_ACTIVITIES_PER_ORDER * 3);

const orderLivePhoneHashes = new Map<string, string>();
function orderLivePhoneHash(phone: string) {
  let hash = orderLivePhoneHashes.get(phone);
  if (!hash) {
    if (orderLivePhoneHashes.size > 20000) orderLivePhoneHashes.clear();
    hash = nodeCrypto.createHash("sha256").update(phone).digest("hex");
    orderLivePhoneHashes.set(phone, hash);
  }
  return hash;
}

const orderLiveSha = (value: string) => nodeCrypto.createHash("sha256").update(value).digest("hex");

/** The same proof for every Live Activity registration: the phone owns the order. One answer for every refusal. */
async function assertOrderLiveOwner(phone: string, orderId: string, caller: { address: string; pair: string }) {
  const order = await findOrderForLiveActivity(orderId);
  // One answer for an unknown order, another person's order and a deleted one.
  if (!order || !orderBelongsToPhone(order, phone) || order?.isDeleted === true || order?.deleted === true) {
    const failures = `${caller.pair}|${orderLivePhoneHash(phone)}`;
    if (orderLiveFailedCallers.exhausted(caller.address) || orderLiveFailedOrders.exhausted(orderId)
      || orderLiveFailedChecks.exhausted(failures)) throw new Error("TOO_MANY_ATTEMPTS");
    orderLiveFailedCallers.spend(caller.address);
    orderLiveFailedOrders.spend(orderId);
    orderLiveFailedChecks.spend(failures);
    throw new Error("ORDER_NOT_FOUND");
  }
  return order;
}

/** One card per device and order: whoever opens it first (the app or a server start) writes this, once. */
const orderLiveLedger = (deviceId: string, orderId: string) => adminDb!.collection("orderLiveStarts").doc(orderLiveSha(`${deviceId}|${orderId}`));

async function registerOrderLiveActivity(input: { phone: string; orderId: string; activityId: string; token: string; language?: string; deviceId?: string; caller: { address: string; pair: string } }) {
  if (!adminDb) throw new Error("LIVE_ACTIVITY_STORAGE_UNAVAILABLE");
  const phone = cleanPhone(input.phone);
  const orderId = String(input.orderId || "").trim();
  const activityId = String(input.activityId || "").trim();
  const token = String(input.token || "").toLowerCase();
  const deviceId = String(input.deviceId || "").trim().slice(0, 80);
  if (phone.length !== 8 || !orderId || !/^[A-Fa-f0-9]{16,200}$/.test(token) || !activityId || activityId.length > 160) throw new Error("INVALID_REGISTRATION");
  const order = await assertOrderLiveOwner(phone, orderId, input.caller);
  // Writes for one order are bounded whatever address they come from.
  if (orderLiveOrderWrites.exhausted(orderId)) throw new Error("TOO_MANY_ATTEMPTS");
  orderLiveOrderWrites.spend(orderId);
  const hash = orderLiveSha(activityId);
  // Per-order cap: re-registering the same activity (a rotated token) is always allowed.
  const followers = await adminDb.collection("orderLiveActivities").where("orderId", "==", orderId).limit(MAX_LIVE_ACTIVITIES_PER_ORDER + 1).get();
  if (followers.docs.filter((doc) => doc.id !== hash).length >= MAX_LIVE_ACTIVITIES_PER_ORDER) throw new Error("TOO_MANY_REGISTRATIONS");
  const language = input.language === "en" ? "en" : "ar";
  const seen = orderLiveState(order, 0, language === "en");
  const known = followers.docs.find((doc) => doc.id === hash)?.data();
  await adminDb.collection("orderLiveActivities").doc(hash).set({
    activityId, orderId, token, phoneHash: orderLivePhoneHash(phone), deviceId,
    language, active: true, updatedAt: new Date().toISOString(), createdAt: known?.createdAt || new Date().toISOString(),
    // What the person has just seen in the app: the next push alerts only for what changes after this.
    lastStage: seen.stage ?? null, lastKind: seen.kind, lastZone: seen.zone ?? null,
    lastPushAt: null, lastPushHash: null, pendingPushHash: null, pendingPushUntil: 0,
    missingReads: 0, missingSince: 0, missingAt: 0,
  }, { merge: true });
  // A card opened by the app is never opened again by the server, also after «إخفاء».
  if (deviceId) await orderLiveLedger(deviceId, orderId).set({ orderId, at: Date.now() }, { merge: true });
  void scheduleOrderLiveHeartbeat();
}

async function registerOrderLiveStartToken(input: { phone: string; orderId: string; token?: string; fcmToken?: string; deviceId: string; registrationId?: string; language?: string; os?: unknown; caller: { address: string; pair: string } }) {
  if (!adminDb) throw new Error("LIVE_ACTIVITY_STORAGE_UNAVAILABLE");
  const phone = cleanPhone(input.phone);
  const orderId = String(input.orderId || "").trim();
  const token = String(input.token || "").toLowerCase();
  const fcmToken = String(input.fcmToken || "").trim();
  const deviceId = String(input.deviceId || "").trim();
  const registrationId = String(input.registrationId || "");
  const validApns = /^[a-f0-9]{16,200}$/.test(token);
  const validFcm = validOrderFcmToken(fcmToken);
  if (phone.length !== 8 || !orderId || (!validApns && !validFcm) || (validFcm && !/^[a-f0-9]{32}$/.test(registrationId)) || !deviceId || deviceId.length > 80) throw new Error("INVALID_REGISTRATION");
  await assertOrderLiveOwner(phone, orderId, input.caller);
  const phoneHash = orderLivePhoneHash(phone);
  const id = orderLiveSha(deviceId);
  const mine = await adminDb.collection("orderLiveStartTokens").where("phoneHash", "==", phoneHash).limit(50).get();
  // The newest devices win; a reinstall never locks its owner out.
  const others = mine.docs.filter((doc) => doc.id !== id)
    .sort((a, b) => Number(b.data().updatedAt || 0) - Number(a.data().updatedAt || 0));
  const ref = adminDb.collection("orderLiveStartTokens").doc(id);
  const revocationRef = adminDb.collection("orderLiveStartTokenRevocations").doc(id);
  await adminDb.runTransaction(async (transaction) => {
    const revoked = await transaction.get(revocationRef);
    if (validFcm && orderFcmRegistrationIsRevoked(revoked.data()?.registrationId, registrationId)) throw new Error("INVALID_REGISTRATION");
    transaction.set(ref, {
      token: validApns ? token : null, fcmToken: validFcm ? fcmToken : null, platform: validFcm ? "android" : "ios",
      androidRegistrationId: validFcm ? registrationId : null,
      deviceId, phoneHash, language: input.language === "en" ? "en" : "ar", os: Math.floor(Number(input.os) || 0), updatedAt: Date.now(),
    });
  });
  await Promise.all(others.slice(MAX_START_TOKENS_PER_PHONE - 1).map((doc) => doc.ref.delete()));
  orderLiveNoDevices.clear();
}

async function removeOrderLiveStartToken(deviceId: unknown, token: unknown, fcmToken: unknown, registrationId: unknown) {
  if (!adminDb) return;
  const device = String(deviceId || "").trim();
  const supplied = String(token || "").toLowerCase();
  const suppliedFcm = String(fcmToken || "").trim();
  const suppliedRegistrationId = String(registrationId || "");
  if (!device || device.length > 80 || (!supplied && !validOrderFcmToken(suppliedFcm))) return;
  const ref = adminDb.collection("orderLiveStartTokens").doc(orderLiveSha(device));
  const revocationRef = adminDb.collection("orderLiveStartTokenRevocations").doc(orderLiveSha(device));
  if (supplied) {
    const snap = await ref.get();
    if (snap.exists && String(snap.data()?.token || "") === supplied) await ref.delete();
    return;
  }
  if (!validOrderFcmToken(suppliedFcm) || !/^[a-f0-9]{32}$/.test(suppliedRegistrationId)) return;
  await adminDb.runTransaction(async (transaction) => {
    const snap = await transaction.get(ref);
    const data = snap.data() || {};
    const sameSession = !snap.exists || String(data.androidRegistrationId || "") === suppliedRegistrationId;
    const sameToken = !snap.exists || orderFcmTokenMatches(data.fcmToken, suppliedFcm) || !data.fcmToken;
    if (!sameSession || !sameToken) return;
    // Keep revocations outside the capped active-token collection so pruning old devices cannot reopen a stale session.
    transaction.set(revocationRef, { registrationId: suppliedRegistrationId, revokedAt: Date.now() });
    if (snap.exists) transaction.delete(ref);
  });
}

async function hideOrderLiveStartToken(deviceId: unknown, fcmToken: unknown, orderId: unknown) {
  if (!adminDb) return;
  const device = String(deviceId || "").trim();
  const suppliedFcm = String(fcmToken || "").trim();
  const hiddenOrder = String(orderId || "").trim();
  if (!device || device.length > 80 || !validOrderFcmToken(suppliedFcm) || !/^[A-Za-z0-9_-]{1,160}$/.test(hiddenOrder)) return;
  const ref = adminDb.collection("orderLiveStartTokens").doc(orderLiveSha(device));
  const snap = await ref.get();
  if (!snap.exists || !orderFcmTokenMatches(snap.data()?.fcmToken, suppliedFcm)) return;
  await ref.set({ androidHiddenKey: hiddenOrder, androidKey: null, androidHash: null, androidStage: null, androidZone: null }, { merge: true });
}

async function unregisterOrderLiveActivity(activityId: unknown, token: unknown) {
  if (!adminDb) return;
  const id = String(activityId || "").trim();
  const suppliedToken = String(token || "").toLowerCase();
  if (!id || id.length > 160 || !/^[a-f0-9]{16,200}$/.test(suppliedToken)) return;
  const hash = nodeCrypto.createHash("sha256").update(id).digest("hex");
  const ref = adminDb.collection("orderLiveActivities").doc(hash);
  const snap = await ref.get();
  if (snap.exists && String(snap.data()?.token || "").toLowerCase() === suppliedToken) await ref.delete();
}

/** The restaurant's number, only when the store settings really hold one. */
async function orderLiveContact(): Promise<string> {
  try {
    const data: any = await getDisplayData([], CONTACT_TTL_MS)
    const settings = { ...(data?.settings || {}), ...(data?.info || {}) };
    const raw = settings.companyPhone || settings.whatsapp || settings.phone || settings.restaurantNumbers?.[0] || "";
    const number = String(raw).replace(/[^\d+]/g, "");
    return number.length >= 8 && number.length <= 16 ? number : "";
  } catch {
    return "";
  }
}

const orderLiveStarted = new Set<string>();
/** Paid orders whose owners had no device able to start a card, so every event does not ask again. */
const orderLiveNoDevices = new Map<string, number>();
const ORDER_LIVE_NO_DEVICES_MS = 60_000;
/** Opens the card on the customer's devices once their payment is confirmed in the stored orders or invoices. */
async function dispatchOrderLiveStarts(orders: any[], invoices: any[] | null, contact: string) {
  const candidates = remoteStartCandidates(orders, invoices);
  if (!candidates.length) return;
  const active = activeOrderIdsByOwner(orders, cleanPhone, orderLivePhoneHash);
  for (const order of candidates) {
    const orderId = String(order.id);
    if (Date.now() - (orderLiveNoDevices.get(orderId) ?? 0) < ORDER_LIVE_NO_DEVICES_MS) continue;
    const hashes = orderOwnerPhones(order, cleanPhone).map(orderLivePhoneHash);
    let devices = 0;
    for (let i = 0; i < hashes.length; i += 30) {
      const tokens = await adminDb!.collection("orderLiveStartTokens").where("phoneHash", "in", hashes.slice(i, i + 30)).get();
      devices += tokens.docs.length;
      await Promise.all(tokens.docs.map(async (doc) => {
        const entry = doc.data();
        if (Date.now() - Number(entry.updatedAt || 0) > START_TOKEN_TTL_MS) { await doc.ref.delete(); return; }
        if (!entry.token) return; // Android FCM tokens are dispatched separately from this APNs start path.
        // One card per person: while another order's card is up for this phone, this one waits (it is the «+1» on that card).
        const up = await adminDb!.collection("orderLiveActivities").where("phoneHash", "==", String(entry.phoneHash || "")).where("active", "==", true).limit(20).get();
        const sameDevice = up.docs.map((card) => card.data()).filter((card) => !card.deviceId || card.deviceId === String(entry.deviceId || doc.id));
        const waitKey = `${entry.deviceId || doc.id}:${orderId}`;
        if (!mayStartRemoteCard(sameDevice, orderId)) { if (orderLiveDeferred.size > 2000) orderLiveDeferred.clear(); orderLiveDeferred.add(waitKey); return; }
        // A start that waited behind another card is not «payment received» any more when it finally goes out: no alert.
        const deferred = orderLiveDeferred.delete(waitKey);
        const english = entry.language === "en";
        const state = orderLiveState(order, otherActiveOrders(active.get(String(entry.phoneHash)), orderId), english);
        if (contact) state.contact = contact;
        const result = await startOncePerDevice(orderLiveLedger(String(entry.deviceId || doc.id), orderId), orderLiveStarted, { orderId, at: Date.now() },
          () => sendActivityKitPush(String(entry.token || ""), liveActivityAps("start", state, {
            identity: { ref: orderReference(order).slice(0, 24), orderId },
            pushToken: Number(entry.os) >= 18,
            ...(deferred ? {} : { alert: english ? { title: "Payment received", body: "Follow your order from here." } : { title: "وصلنا الدفع", body: "تابع طلبك من هنا." } }),
          }), 10));
        if (!result) return;
        if (result.dead) await doc.ref.delete();
        if (!result.sent && !result.dead && result.reason !== "APNS_NOT_CONFIGURED") console.warn("[OrderLive] APNs start failed:", result.reason);
      }));
    }
    if (!devices) { if (orderLiveNoDevices.size > 2000) orderLiveNoDevices.clear(); orderLiveNoDevices.set(orderId, Date.now()); }
  }
}

// An unchanged card is refreshed before its stale date by one Cloud Task, booked only while a card is up
// (no minute polling, no always-on CPU). Without the two variables nothing is booked.
let orderLiveHeartbeatBooked = 0;
let orderLiveWakeBooked = 0;
/** Remote starts that waited behind another card on the same device (this instance only). */
const orderLiveDeferred = new Set<string>();
/** One data-only Android card per device; text is assembled locally from numeric stage/count fields. */
async function dispatchOrderLiveAndroid(orders: any[], invoices: any[] | null): Promise<{ active: boolean; countdowns: number[] }> {
  if (!adminDb || !orderLiveFcm.configured() || !isUsableOrdersRead(orders)) return { active: false, countdowns: [] };
  const byId = new Map<string, any>();
  for (const order of [...(Array.isArray(invoices) ? invoices : []), ...orders]) {
    const id = String(order?.id || "");
    if (id) byId.set(id, order); // Current orders win over their invoice snapshots.
  }
  const all = [...byId.values()];
  const ownerHashes = [...new Set(all.flatMap((order) => orderOwnerPhones(order, cleanPhone).map(orderLivePhoneHash)))];
  const tokens = new Map<string, any>();
  for (let i = 0; i < ownerHashes.length; i += 30) {
    const snap = await adminDb.collection("orderLiveStartTokens").where("phoneHash", "in", ownerHashes.slice(i, i + 30)).get();
    for (const doc of snap.docs) tokens.set(doc.id, doc);
  }
  const countdowns: number[] = [];
  let active = false;
  for (const doc of tokens.values()) {
    const entry = doc.data() || {};
    const token = entry.fcmToken;
    if (!validOrderFcmToken(token)) continue;
    const now = Date.now();
    if (now - Number(entry.updatedAt || 0) > START_TOKEN_TTL_MS) {
      await doc.ref.set({ fcmToken: null, androidKey: null, androidHash: null }, { merge: true });
      continue;
    }
    const phoneHash = String(entry.phoneHash || "");
    const english = entry.language === "en";
    const viewer = (phone: string) => orderLivePhoneHash(cleanPhone(phone)) === phoneHash;
    const owned = all.filter((order) => orderOwnerPhones(order, cleanPhone).some((phone) => orderLivePhoneHash(phone) === phoneHash));
    const liveOwned = owned.filter((order) => {
      if (String(order?.id || "") === String(entry.androidHiddenKey || "")) return false;
      const state = orderLiveState(order, 0, english, { viewer });
      const plan = planOrderLivePush(order, english ? "en" : "ar", 0, { viewer });
      return plan?.event === "update" && state.stage !== "payment";
    });
    const liveStates = liveOwned.map((order) => ({
      order,
      state: orderLiveState(order, Math.max(0, liveOwned.length - 1), english, { viewer }),
    }));
    liveStates.sort((a, b) => liveRelevance(b.state) - liveRelevance(a.state)
      || Number(a.state.endsAt || Number.MAX_SAFE_INTEGER) - Number(b.state.endsAt || Number.MAX_SAFE_INTEGER)
      || String(a.order.id).localeCompare(String(b.order.id)));
    const selected = liveStates[0];
    const currentKey = String(entry.androidKey || "");
    if (currentKey) active = true; // A failed push must still get a later Cloud Tasks retry.
    let action: "start" | "update" | "end";
    let key: string;
    let state: ReturnType<typeof orderLiveState>;
    if (selected) {
      key = String(selected.order.id);
      state = selected.state;
      action = currentKey === key ? "update" : "start";
      if (entry.androidExpiredKey === key) continue;
      if (currentKey === key && Number(entry.androidStartedAt || now) + LIVE_ACTIVITY_MAX_MS <= now) {
        action = "end";
        entry.androidExpiredKey = key;
      }
    } else if (currentKey && (invoices !== null || owned.some((order) => String(order.id) === currentKey))) {
      key = currentKey;
      const old = byId.get(key);
      state = old ? orderLiveState(old, 0, english, { viewer }) : {
        headline: "", kind: "cancelled", done: 0, total: 0, others: 0, english, stage: "cancelled",
      } as ReturnType<typeof orderLiveState>;
      action = "end";
    } else continue; // Failed invoice read: absence is unknown, so do not remove the current card.

    const data = orderLiveFcmData(action, key, state, entry.androidRegistrationId);
    if (!data) continue;
    const hash = nodeCrypto.createHash("sha256").update(JSON.stringify({ key, ...data, liveAction: undefined })).digest("hex");
    const lastAt = Number(entry.androidAt || 0);
    if (action === "update" && entry.androidHash === hash && now - lastAt < LIVE_HEARTBEAT_AFTER_MS) {
      active = true;
      if (Number(state.endsAt) > 0) countdowns.push(Number(state.endsAt));
      continue;
    }
    const important = action !== "update" || entry.androidStage !== state.stage || entry.androidZone !== (state.zone || null);
    const result = await orderLiveFcm.send(token, data, important);
    if (result.dead) {
      await doc.ref.set({ fcmToken: null, androidKey: null, androidHash: null }, { merge: true });
      continue;
    }
    if (!result.sent) {
      if (!result.skipped) console.warn("[OrderLive] Android FCM failed:", result.reason);
      continue;
    }
    if (action === "end") {
      await doc.ref.set({ androidKey: null, androidHash: null, androidStage: null, androidZone: null,
        androidAt: now, ...(entry.androidExpiredKey ? { androidExpiredKey: entry.androidExpiredKey } : {}) }, { merge: true });
      continue;
    }
    active = true;
    await doc.ref.set({ androidKey: key, androidHash: hash, androidStage: state.stage || null,
      androidZone: state.zone || null, androidAt: now, androidStartedAt: action === "start" ? now : Number(entry.androidStartedAt || now),
      updatedAt: now }, { merge: true });
    if (Number(state.endsAt) > 0) countdowns.push(Number(state.endsAt));
  }
  if (active) await scheduleOrderLiveHeartbeat();
  return { active, countdowns };
}
/** One Cloud Task on the heartbeat queue at `at` (ms). A name per instant: booking the same instant twice is answered 409 and is fine. */
async function bookOrderLiveTask(at: number, name: string): Promise<boolean> {
  const queue = process.env.LIVE_HEARTBEAT_QUEUE;
  const url = process.env.LIVE_HEARTBEAT_URL;
  const serviceAccountEmail = process.env.LIVE_TRIGGER_SA;
  if (!queue || !url || !serviceAccountEmail) return false;
  try {
    const { access_token } = await admin.credential.applicationDefault().getAccessToken();
    const response = await fetch(`https://cloudtasks.googleapis.com/v2/${queue}/tasks`, {
      method: "POST",
      headers: { authorization: `Bearer ${access_token}`, "content-type": "application/json" },
      body: JSON.stringify({ task: { name: `${queue}/tasks/${name}-${at}`, scheduleTime: new Date(at).toISOString(), httpRequest: { url, httpMethod: "POST", oidcToken: { serviceAccountEmail, audience: url } } } }),
    });
    // 409: already booked for this slot (by this or another instance).
    if (response.ok || response.status === 409) return true;
    console.warn("[OrderLive] task not booked:", response.status);
  } catch (error) {
    console.warn("[OrderLive] task not booked:", error);
  }
  return false;
}
async function scheduleOrderLiveHeartbeat() {
  const slot = 5 * 60 * 1000;
  const at = (Math.floor(Date.now() / slot) + 3) * slot; // 10 to 15 minutes from now
  if (orderLiveHeartbeatBooked === at) return;
  if (await bookOrderLiveTask(at, "order-live")) orderLiveHeartbeatBooked = at;
}

// A share collection counts down on the phone by itself; the server only has to speak at two instants: the start of its last
// quarter hour (the one sound) and just after its end (so the card never sits on a frozen 0:00). Same queue, same account.
async function scheduleOrderLiveWake(endsAtSeconds: Array<number | undefined>) {
  const at = nextLiveWake(endsAtSeconds, Date.now());
  if (at === undefined || orderLiveWakeBooked === at) return;
  if (await bookOrderLiveTask(at, "order-live-w")) orderLiveWakeBooked = at;
}

/** Events and heartbeats: one run at a time and 5 seconds apart. Rejects when the stored orders could not be read. */
const ORDER_LIVE_MIN_RUN_MS = 5_000;
const runOrderLiveDispatch = spacedRunner(async () => {
  orderLiveInvoices = null; // an order just paid is already among the invoices
  const orders = await readOrdersShardStrict();
  if (adminDb && !orders) throw new Error("ORDERS_READ_FAILED");
  await dispatchOrderLiveActivities(orders);
}, ORDER_LIVE_MIN_RUN_MS);

let orderLiveWatchStarted = false;
async function dispatchOrderLiveActivities(orders: any[] | null) {
  if (!adminDb) return;
  // A failed, unparsable or empty read says nothing about any order: never update or end an activity on it.
  if (!isUsableOrdersRead(orders)) return;
  orderLiveOrdersSnapshot = orders;
  orderLiveOrdersSnapshotAt = Date.now();
  let widgets: Promise<void> | undefined;
  let starting: Promise<void> | undefined;
  try {
    const contact = await orderLiveContact();
    const recentInvoices = await loadOrderLiveInvoices();
    // Remote start runs beside the updates: its failure or slowness never holds them back.
    starting = dispatchOrderLiveStarts(orders, recentInvoices, contact)
      .catch((error) => console.warn("[OrderLive] remote start failed:", error));
    widgets = dispatchOrderWidgets(orders, recentInvoices).catch((error) => console.warn("[Widgets] refresh failed:", error));
    const androidDispatch = dispatchOrderLiveAndroid(orders, recentInvoices)
      .catch((error) => { console.warn("[OrderLive] Android FCM dispatch failed:", error); return { active: false, countdowns: [] }; });
    const records = await adminDb.collection("orderLiveActivities").get();
    if (records.empty) {
      const android = await androidDispatch;
      await scheduleOrderLiveWake(android.countdowns);
      return;
    }
    const byOrder = new Map(orders.map((order: any) => [String(order?.id || ""), order]));
    let activeByOwner: Map<string, Set<string>> | null = null;
    const countdowns: Array<number | undefined> = [];
    await Promise.all(records.docs.map(async (record) => {
      const entry = record.data();
      const lastActivityAt = Date.parse(String(entry.updatedAt || entry.lastPushAt || ""));
      if (Number.isFinite(lastActivityAt) && Date.now() - lastActivityAt > 48 * 60 * 60 * 1000) {
        await record.ref.delete();
        return;
      }
      if (!entry.active) return;
      const orderId = String(entry.orderId || "");
      let order = byOrder.get(orderId);
      let plan: ReturnType<typeof planOrderLivePush> = null;
      if (!order) {
        // Not among the orders. It may have been paid and moved to the invoices: then its invoice is followed.
        const invoices = await loadOrderLiveInvoices();
        if (!invoices) return; // the invoices could not be read: nothing is known, nothing is pushed
        order = findLiveRecord(invoices, orderId);
        if (!order) {
          // Positively absent from both in a successful read. One absence proves nothing; the activity is ended only
          // after it stays absent across several spaced successful reads (trackMissingOrder).
          const missing = trackMissingOrder(entry, Date.now());
          if (missing.counted) {
            await record.ref.set({ missingReads: missing.missingReads, missingSince: missing.missingSince, missingAt: missing.missingAt }, { merge: true });
          }
          if (!missing.end) return;
          plan = removedOrderPush(entry.language);
        }
      }
      if (order) {
        if (Number(entry.missingReads) > 0) await record.ref.set({ missingReads: 0, missingSince: 0, missingAt: 0 }, { merge: true });
        activeByOwner ??= activeOrderIdsByOwner(orders, cleanPhone, orderLivePhoneHash);
        // The registered phone is known only as a hash: it finds this device's own share among the order's participants.
        const viewer = (phone: string) => orderLivePhoneHash(cleanPhone(phone)) === String(entry.phoneHash || "");
        plan = planOrderLivePush(order, entry.language, otherActiveOrders(activeByOwner.get(String(entry.phoneHash || "")), orderId), { viewer });
      }
      if (!plan) return;
      const { event, state } = plan;
      if (event === "update") countdowns.push(state.endsAt);
      if (contact && event === "update") state.contact = contact;
      const stateHash = nodeCrypto.createHash("sha256").update(JSON.stringify({ event, state })).digest("hex");
      const decision = await adminDb!.runTransaction(async (transaction) => {
        const current = await transaction.get(record.ref);
        if (!current.exists) return null;
        const value = current.data() || {};
        const wanted = decideLivePush(value, plan!, stateHash);
        if (!wanted) return null;
        // One APNs send at a time per activity, even when concurrent orders snapshots differ.
        if (value.pendingPushHash && Number(value.pendingPushUntil || 0) > Date.now()) return null;
        transaction.set(record.ref, { pendingPushHash: stateHash, pendingPushUntil: Date.now() + 60_000 }, { merge: true });
        return wanted;
      });
      if (!decision) return;

      const result = await sendActivityKitPush(String(entry.token || ""), liveActivityAps(event, state, { alert: decision.alert }), decision.priority);
      if (result.dead || (result.sent && event === "end")) {
        await record.ref.delete();
      } else if (result.sent) {
        await adminDb!.runTransaction(async (transaction) => {
          const current = await transaction.get(record.ref);
          if (!current.exists || current.data()?.pendingPushHash !== stateHash) return;
          transaction.set(record.ref, { lastPushHash: stateHash, lastPushAt: new Date().toISOString(), lastStage: state.stage ?? null, lastKind: state.kind, lastZone: state.zone ?? null, pendingPushHash: null, pendingPushUntil: 0 }, { merge: true });
        });
      } else {
        await adminDb!.runTransaction(async (transaction) => {
          const current = await transaction.get(record.ref);
          if (!current.exists || current.data()?.pendingPushHash !== stateHash) return;
          // A failed heartbeat keeps the hash: the state itself already reached the device.
          transaction.set(record.ref, { ...(decision.heartbeat ? {} : { lastPushHash: null }), pendingPushHash: null, pendingPushUntil: 0 }, { merge: true });
        });
        if (result.reason !== "APNS_NOT_CONFIGURED") console.warn("[OrderLive] APNs update failed:", result.reason);
      }
    }));
    const stillUp = records.docs.some((doc) => {
      const born = Date.parse(String(doc.data().createdAt || ""));
      return doc.data().active && (!Number.isFinite(born) || Date.now() - born < LIVE_ACTIVITY_MAX_MS);
    });
    const android = await androidDispatch;
    if (stillUp || android.active) await scheduleOrderLiveHeartbeat();
    await scheduleOrderLiveWake([...countdowns, ...android.countdowns]);
  } catch (error) {
    console.warn("[OrderLive] Firestore dispatch failed:", error);
  } finally {
    await widgets;
    await starting; // the request stays open while there is work: Cloud Run gives CPU only then
  }
}

function startOrderLiveActivityWatcher() {
  if (orderLiveWatchStarted || !adminDb) return;
  orderLiveWatchStarted = true;
  const ordersRef = adminDb.collection("appData").doc("shared_company_data").collection("shards").doc("orders");
  ordersRef.onSnapshot((snapshot) => {
    if (snapshot.exists) void dispatchOrderLiveActivities(readShardArrayStrict("orders", snapshot.data()));
  }, (error) => console.warn("[OrderLive] Firestore watcher error:", error));
  // Fulfillment can continue on an invoice after payment moves the order.
  adminDb.collection("appData").doc("shared_company_data").collection("shards").doc("invoices")
    .onSnapshot(() => {
      orderLiveInvoices = null;
      void readOrdersShardStrict().then(orders => dispatchOrderLiveActivities(orders)).catch(() => undefined);
    }, (error) => console.warn("[OrderLive] invoice watcher error:", error));
  // Cloud Run must have at least one CPU-allocated instance for these timers to run.
  // Polling recovers APNs failures and deliveries if a Firestore event was missed.
  const poll = setInterval(async () => {
    try {
      await dispatchOrderLiveActivities(await readOrdersShardStrict());
    } catch (error) {
      console.warn("[OrderLive] recovery poll failed:", error);
    }
  }, 60_000);
  poll.unref?.();
}

// ═══ Home Screen widgets (apple/GlanceKit, google/android/GlanceKit) ═══
// A widget's key opens one words-only reading. It is given on the Live Activity's proof (the phone owns that order). That proof
// is only as strong as the card's: the public tracking lookup answers by phone, so this reading carries less than it does.
// WIDGET_GLANCE=off and WIDGET_PUSH=off turn the reading or the pushes off.
async function sendGlancePush(kind: "widgets" | "background", token: string): Promise<{ sent: boolean; dead?: boolean; reason?: string }> {
  const jwt = getApnsJwt();
  if (!jwt || !token) return { sent: false, reason: "APNS_NOT_CONFIGURED" };
  const { headers, body } = glanceApns(kind, process.env.APNS_BUNDLE_ID || "com.dralfailakawi.alturath");
  const host = process.env.APNS_ENV === "sandbox" ? "https://api.sandbox.push.apple.com" : "https://api.push.apple.com";
  return new Promise((resolve) => {
    let settled = false;
    const client = nodeHttp2.connect(host);
    const timer = setTimeout(() => finish({ sent: false, reason: "APNS_TIMEOUT" }), 15000);
    const finish = (result: { sent: boolean; dead?: boolean; reason?: string }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { client.close(); } catch {}
      if (!result.sent) console.warn("[Widgets] APNs refresh failed:", result.reason);
      resolve(result);
    };
    client.on("error", (error) => finish({ sent: false, reason: `APNS_CONN ${error.message}` }));
    const req = client.request({ ":method": "POST", ":path": `/3/device/${token}`, authorization: `bearer ${jwt}`, ...headers,
      "apns-expiration": String(Math.floor(Date.now() / 1000) + 3600), "content-type": "application/json" });
    let status = 0;
    let text = "";
    req.on("response", (h) => { status = Number(h[":status"] || 0); });
    req.setEncoding("utf8");
    req.on("data", (chunk) => { text += chunk; });
    req.on("end", () => {
      if (status === 200) return finish({ sent: true });
      let reason = "";
      try { reason = String(JSON.parse(text).reason || ""); } catch { reason = text.slice(0, 120); }
      finish({ sent: false, dead: status === 410 || /BadDeviceToken|Unregistered|DeviceTokenNotForTopic/i.test(reason), reason: `APNS_${status} ${reason}` });
    });
    req.on("error", (error) => finish({ sent: false, reason: `APNS_REQ ${error.message}` }));
    req.end(body);
  });
}

const orderOwnerHash = (phone: string) => orderLivePhoneHash(cleanPhone(phone));
/** The reading of one person's orders; throws when the stored orders could not be read (an outage, never «no orders»). */
let orderGlanceOrdersRead: Promise<void> | null = null;
async function readOrderGlance(owner: string, language: string) {
  // The watcher keeps the snapshot current; an older one is read again once, however many widgets ask at the same moment.
  if (!orderLiveOrdersSnapshot || Date.now() - orderLiveOrdersSnapshotAt > 60_000) {
    orderGlanceOrdersRead ??= readOrdersShardStrict()
      .then((fresh) => {
        if (!isUsableOrdersRead(fresh)) throw new Error("ORDERS_READ_FAILED");
        orderLiveOrdersSnapshot = fresh;
        orderLiveOrdersSnapshotAt = Date.now();
      })
      .finally(() => { orderGlanceOrdersRead = null; });
    await orderGlanceOrdersRead;
  }
  const invoices = await loadOrderLiveInvoices();
  if (!invoices) throw new Error("INVOICES_READ_FAILED");
  return orderGlanceReading(ordersOfOwner(orderLiveOrdersSnapshot!, invoices, (phone) => orderOwnerHash(phone) === owner, cleanPhone), language === "en");
}
const orderGlance = createGlance({
  store: firestoreGlanceStore(() => adminDb, "orderWidgetKeys"),
  read: (record) => readOrderGlance(record.owner, record.language),
  send: sendGlancePush,
  sendFcm: glanceFcmSender(() => adminMessaging),
  readingOn: () => process.env.WIDGET_GLANCE !== "off",
  pushOn: () => process.env.WIDGET_PUSH !== "off",
});
const orderGlancePushes = createOwnerDispatch({
  owners: async () => adminDb ? (await adminDb.collection("orderWidgetKeys").select("owner").get()).docs.map((doc) => String(doc.data().owner || "")) : [],
  changed: (owner) => orderGlance.changed(owner, { urgent: true }),
});
async function dispatchOrderWidgets(orders: any[], invoices: any[] | null) {
  if (!adminDb || !invoices || process.env.WIDGET_GLANCE === "off" || process.env.WIDGET_PUSH === "off") return;
  await orderGlancePushes.run((wanted) => orderGlanceHashes(orders, invoices, wanted, orderOwnerHash, cleanPhone));
}

async function sendDiwaniyaExternalPush(input: {
  toPhones: any[];
  title: string;
  body: string;
  type: string;
  url?: string;
  orderId?: string;
  squadId?: string;
  detail?: DiwaniyaPushDetail;
}) {
  if (!adminMessaging || !IMPORTANT_DIWANIYA_PUSH_TYPES.has(String(input.type || ""))) {
    return { success: false, skipped: true, reason: "messaging-disabled-or-type-muted" };
  }

  const phones = new Set((input.toPhones || []).map(cleanPhone).filter(Boolean));
  if (!phones.size) return { success: false, skipped: true, reason: "no-recipients" };
  // Lock-screen text: chosen from the push type plus first name / diwaniya name / count, never from the caller-supplied title/body, a phone, an address or typed text.
  const safeText = diwaniyaPushText(input.type, false, input.detail);

  try {
    const appData = await getAppData();
    const tokens = (Array.isArray(appData.diwaniyaPushTokens) ? appData.diwaniyaPushTokens : [])
      .filter((item: any) => phones.has(cleanPhone(item?.phone)))
      .filter((item: any) => item?.active !== false && item?.token)
      .filter((item: any) => {
        const prefs = item?.prefs || {};
        if (input.type === "join_request") return true;
        if (input.type === "presence_in") return prefs.presence !== false;
        if (input.type === "qatya_request") return prefs.qatya !== false;
        if (input.type === "roulette_result") return prefs.roulette !== false;
        return false;
      });

    // iOS app tokens are APNs tokens: they go straight to APNs, never through FCM.
    const nativeTokens = [...new Set(tokens.filter((item: any) => String(item.platform) === "ios-native").map((item: any) => String(item.token)).filter(Boolean))] as string[];
    const nativeSet = new Set(nativeTokens);
    const uniqueTokens = [...new Set(tokens.map((item: any) => String(item.token)).filter(Boolean))].filter((t) => !nativeSet.has(String(t))) as string[];
    if (!uniqueTokens.length && !nativeTokens.length) return { success: false, skipped: true, reason: "no-active-tokens" };

    let nativeSuccess = 0;
    let nativeFailure = 0;
    if (nativeTokens.length) {
      const nativeData: Record<string, string> = {
        type: String(input.type || "diwaniya"),
        url: normalizePushUrl(input.url),
        orderId: String(input.orderId || ""),
        squadId: String(input.squadId || ""),
      };
      const nativeResults = await Promise.all(
        nativeTokens.map(async (deviceToken) => ({ deviceToken, result: await sendApnsToToken(deviceToken, safeText.title, safeText.body, nativeData) })),
      );
      nativeSuccess = nativeResults.filter((r) => r.result.sent).length;
      nativeFailure = nativeResults.length - nativeSuccess;
      const deadNative = nativeResults.filter((r) => r.result.dead).map((r) => r.deviceToken);
      if (deadNative.length) {
        await updateAppDataAtomically((current) => {
          const bad = new Set(deadNative);
          const currentTokens = Array.isArray(current.diwaniyaPushTokens) ? current.diwaniyaPushTokens : [];
          return {
            diwaniyaPushTokens: currentTokens.map((item: any) =>
              bad.has(String(item.token)) ? { ...item, active: false, disabledAt: new Date().toISOString() } : item
            )
          };
        });
      }
      if (nativeFailure) console.warn("[DIWANIYA_PUSH] APNs failures:", nativeResults.filter((r) => !r.result.sent).map((r) => r.result.reason).slice(0, 3));
      if (!uniqueTokens.length) return { success: nativeSuccess > 0, successCount: nativeSuccess, failureCount: nativeFailure };
    }

    const pushUrl = normalizePushUrl(input.url);
    const pushEventId = `diwaniya-${input.type}-${input.orderId || input.squadId || Date.now()}`;
    const baseMessage = {
      notification: {
        title: safeText.title,
        body: safeText.body,
      },
      data: {
        type: String(input.type || "diwaniya"),
        url: pushUrl,
        click_action: pushUrl,
        orderId: String(input.orderId || ""),
        squadId: String(input.squadId || ""),
        eventId: pushEventId,
        notificationTag: pushEventId,
        title: safeText.title,
        body: safeText.body,
      },
      webpush: {
        headers: {
          Urgency: input.type === "presence_in" ? "normal" : "high",
          TTL: input.type === "presence_in" ? "120" : "600",
        },
        fcmOptions: {
          link: pushUrl,
        },
        notification: {
          icon: "/icon-192.png",
          badge: "/icon-180.png",
          tag: pushEventId,
          renotify: input.type !== "presence_in",
          requireInteraction: input.type === "qatya_request",
          silent: input.type === "presence_in",
        },
      },
    };

    const tokenBatches: string[][] = [];
    for (let i = 0; i < uniqueTokens.length; i += 500) tokenBatches.push(uniqueTokens.slice(i, i + 500));
    const batchResponses = await Promise.all(
      tokenBatches.map(async (batchTokens) => ({
        tokens: batchTokens,
        response: await adminMessaging.sendEachForMulticast({ ...baseMessage, tokens: batchTokens }),
      }))
    );
    const response = {
      successCount: batchResponses.reduce((sum, item) => sum + item.response.successCount, 0),
      failureCount: batchResponses.reduce((sum, item) => sum + item.response.failureCount, 0),
      responses: batchResponses.flatMap((item) => item.response.responses),
    };

    const invalidTokens = batchResponses.flatMap(({ tokens: batchTokens, response: batchResponse }) =>
      batchResponse.responses
        .map((r, idx) => {
          if (r.success) return "";
          const code = (r.error as any)?.code || "";
          return (
            code === "messaging/registration-token-not-registered" ||
            code === "messaging/invalid-registration-token"
          ) ? batchTokens[idx] : "";
        })
        .filter(Boolean)
    );
    if (invalidTokens.length > 0) {
      await updateAppDataAtomically((current) => {
        const bad = new Set(invalidTokens);
        const currentTokens = Array.isArray(current.diwaniyaPushTokens) ? current.diwaniyaPushTokens : [];
        return {
          diwaniyaPushTokens: currentTokens.map((item: any) =>
            bad.has(String(item.token)) ? { ...item, active: false, disabledAt: new Date().toISOString() } : item
          )
        };
      });
    }

    return { success: true, successCount: response.successCount + nativeSuccess, failureCount: response.failureCount + nativeFailure };
  } catch (error: any) {
    console.warn("[DIWANIYA_PUSH] send skipped:", error?.message || String(error));
    return { success: false, error: error?.message || String(error) };
  }
}

export const app = express();
// One proxy hop (Cloud Run's load balancer) so req.ip resolves to the real
// client for rate limiting instead of the proxy address.
app.set("trust proxy", 1);
let serverStarted = false;
export async function startServer() {
  if (serverStarted) return app;
  serverStarted = true;

  // Baseline security response headers. Conservative set that does not alter
  // API/payload behavior: prevents MIME sniffing, clickjacking (same-origin
  // framing is preserved so the app's own pages still work), and trims the
  // referrer sent cross-origin. No CSP here to avoid breaking inline scripts /
  // the payment-gateway redirect flow.
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "SAMEORIGIN");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("X-Permitted-Cross-Domain-Policies", "none");
    next();
  });

  // Liveness for the «نُحدّث البرنامج» page and the in-app notice: read-only, no auth,
  // no datastore. Placed before every auth/rate-limit middleware on purpose.
  app.get("/api/health", (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.json({ ok: true });
  });

// Per-IP rate limit in front of authenticated admin/debug surfaces so token
// verification can't be hammered by anonymous callers.
const adminRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
});

// Guards the 4-digit squad temp-code join (an OTP-style secret) against
// per-IP brute force. Generous enough for legitimate retries.
const tempCodeLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
});

// The Live Activity token endpoints are public (phone + order id, like /api/track-orders), so they are throttled.
// Keyed on the caller's last public hop (see orderLiveClientKeys), never the phone and never a caller-written hop:
// nobody can spend another person's budget by sending their number, and nobody can mint fresh buckets with a random
// X-Forwarded-For. Behind the Hosting rewrite that hop is a Hosting edge shared by many customers, so this is only a
// flood backstop set far above real use (one call per activity token). Registering and unregistering have separate
// buckets. Failed ownership checks (per address, per order, per address pair + phone) and writes per order are bounded
// inside registerOrderLiveActivity, and only failures are counted there.
const orderLiveCaller = (req: any) => orderLiveClientKeys(
  String(req.socket?.remoteAddress || req.ip || ""),
  req.headers?.["x-forwarded-for"],
  (ip) => ipKeyGenerator(ip),
);
const orderLiveLimiter = () => rateLimit({
  windowMs: LIVE_ACTIVITY_WINDOW_MS,
  max: 1200,
  standardHeaders: true,
  legacyHeaders: false,
  // The unforgeable last public hop only: a caller-written X-Forwarded-For can never mint a fresh bucket.
  keyGenerator: (req) => orderLiveCaller(req).address,
  message: { ok: false, error: "Too many requests" },
});
const orderLiveRegisterLimiter = orderLiveLimiter();
const orderLiveUnregisterLimiter = orderLiveLimiter();
// Applied to refused calls only. Callers behind Hosting share an edge address, so a verified wake-up must never be
// counted, or strangers' failures would answer it with 429.
const orderLiveEventsLimiter = rateLimit({
  windowMs: LIVE_ACTIVITY_WINDOW_MS,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => orderLiveCaller(req).address,
  message: { ok: false, error: "Too many requests" },
});
const orderLiveTokenVerifier = new OAuth2Client();
const orderLiveTriggerOnly = orderLiveTriggerAuth({
  serviceAccount: () => process.env.LIVE_TRIGGER_SA || "",
  audienceHosts: () => process.env.LIVE_EVENTS_HOSTS || "",
  verify: async (idToken) => (await orderLiveTokenVerifier.verifyIdToken({ idToken })).getPayload(),
  refused: (req, res, status) => orderLiveEventsLimiter(req, res, () => res.status(status).end()),
});
const orderLiveStateLimiter = orderLiveLimiter();
const trackLookups = new TrackLookupBudget();
const orderWidgetLimiter = orderLiveLimiter();
/** Reads per key: far above what the system lets a widget ask for. */
const orderWidgetReads = new WindowBudget(60);

// Middleware to protect admin routes
const adminAuthOnly = async (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized: Missing or invalid token format' });
  }

  const token = authHeader.split('Bearer ')[1];
  try {
     const decodedToken = await admin.auth().verifyIdToken(token);

     // Must explicitly enforce an admin boundary.
     // Standard implementations use the 'admin' custom claim or 'role' claim.
     if (decodedToken.admin !== true && decodedToken.role !== 'admin') {
         return res.status(403).json({ error: 'Forbidden: Insufficient privileges' });
     }

     req.user = decodedToken;
     next();
  } catch (error) {
     return res.status(401).json({ error: 'Unauthorized: Invalid token' });
  }
};

  app.use("/api/admin", adminRateLimit, adminAuthOnly);
  // const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  console.log(`[STARTUP] Using PORT: ${PORT}`);
  console.log(`[STARTUP] NODE_ENV: ${process.env.NODE_ENV}`);
  console.log(`[STARTUP] DEFAULT_APP_PORT: ${process.env.DEFAULT_APP_PORT}`);

  // 2mb: نسخ الواجهة القديمة المخزّنة عند العملاء ترسل صور المنتجات داخل الطلب.
  app.use(express.json({
    limit: "2mb",
    // UPayments signs the exact webhook bytes (HMAC); keep them for the webhook paths only.
    verify: (req: any, _res, buf) => {
      if (/^\/api\/(webhook\/upayments|payment-webhook)/.test(String(req.originalUrl || req.url || ""))) {
        req.rawBody = buf;
      }
    },
  }));
  startOrderLiveActivityWatcher();
  app.use("/api", (_req, res, next) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Expires", "0");
    res.setHeader("Surrogate-Control", "no-store");
    next();
  });

  app.post("/api/diwaniya-push/register", async (req, res) => {
    try {
      const { phone, token, squadId, prefs, userAgent, platform, standalone, notificationPermission, currentUrl } = req.body || {};
      const clean = cleanPhone(phone);
      const cleanToken = String(token || "").trim();
      if (!clean || !cleanToken) return res.status(400).json({ error: "Missing phone or token" });

      const ok = await updateAppDataAtomically((current) => {
        const tokens = Array.isArray(current.diwaniyaPushTokens) ? [...current.diwaniyaPushTokens] : [];
        const now = new Date().toISOString();
        const nextPrefs = {
          qatya: prefs?.qatya !== false,
          roulette: prefs?.roulette !== false,
        };
        const idx = tokens.findIndex((item: any) => String(item.token) === cleanToken);
        const entry = {
          phone: clean,
          token: cleanToken,
          squadId: squadId ? String(squadId) : "",
          prefs: nextPrefs,
          active: true,
          userAgent: String(userAgent || "").slice(0, 300),
          platform: String(platform || "").slice(0, 40),
          standalone: Boolean(standalone),
          notificationPermission: String(notificationPermission || "").slice(0, 40),
          currentUrl: String(currentUrl || "").slice(0, 300),
          updatedAt: now,
          createdAt: idx >= 0 ? tokens[idx].createdAt || now : now,
        };
        if (idx >= 0) tokens[idx] = { ...tokens[idx], ...entry };
        else tokens.unshift(entry);
        return { diwaniyaPushTokens: tokens.slice(0, 1200) };
      });

      if (!ok) return res.status(500).json({ error: "Failed to save push token" });
      res.json({ success: true });
    } catch (error: any) {
      res.status(500).json({ error: error?.message || String(error) });
    }
  });

  app.post("/api/diwaniya-push/unregister", async (req, res) => {
    try {
      const { phone, token } = req.body || {};
      const clean = cleanPhone(phone);
      const cleanToken = String(token || "").trim();
      const ok = await updateAppDataAtomically((current) => {
        const tokens = Array.isArray(current.diwaniyaPushTokens) ? [...current.diwaniyaPushTokens] : [];
        return {
          diwaniyaPushTokens: tokens.map((item: any) => {
            const matchesToken = cleanToken && String(item.token) === cleanToken;
            const matchesPhone = !cleanToken && clean && cleanPhone(item.phone) === clean;
            return matchesToken || matchesPhone ? { ...item, active: false, disabledAt: new Date().toISOString() } : item;
          })
        };
      });
      if (!ok) return res.status(500).json({ error: "Failed to disable push token" });
      res.json({ success: true });
    } catch (error: any) {
      res.status(500).json({ error: error?.message || String(error) });
    }
  });
  app.use(express.urlencoded({ extended: true }));

  // API Routes

  // Fulfillment access is scoped to the manager or an explicitly enabled kitchen account.
  // Kitchen users never receive the shared company document or payment/customer fields.
  const fulfillmentLimit = rateLimit({ windowMs: 60_000, limit: 60, standardHeaders: true, legacyHeaders: false });
  const fulfillmentAuth = async (req: any, res: any, next: any) => {
    if (!adminDb) return res.status(503).json({ error: "Service unavailable" });
    const match = /^Bearer ([^ ]+)$/.exec(String(req.headers.authorization || ""));
    if (!match) return res.status(401).json({ error: "Sign in required" });
    try {
      const token = await admin.auth().verifyIdToken(match[1], true);
      const manager = canManageFulfillment(token);
      const account = manager ? null : await admin.auth().getUser(token.uid);
      if (!manager && (account?.disabled || account?.customClaims?.orderKitchen !== true))
        return res.status(403).json({ error: "Access denied" });
      req.fulfillmentActor = { uid: token.uid, manager };
      next();
    } catch { return res.status(401).json({ error: "Invalid session" }); }
  };
  app.use("/api/fulfillment", fulfillmentLimit, fulfillmentAuth);
  app.get("/api/fulfillment/queue", async (req: any, res) => {
    try {
      const ref = adminDb!.collection("appData").doc("shared_company_data");
      const [root, orders, invoices] = await Promise.all([
        ref.get(), readShard("orders", adminShardReader()), readShard("invoices", adminShardReader()),
      ]);
      if (!root.exists) return res.status(503).json({ error: "Data unavailable" });
      const read = (key: "orders" | "invoices", shard: ShardRead) => shard.exists
        ? shard.value : Array.isArray(root.data()?.[key]) ? root.data()![key] : [];
      const queue = fulfillmentQueue(read("orders", orders), read("invoices", invoices));
      return res.json({ manager: req.fulfillmentActor.manager, queue });
    } catch { return res.status(503).json({ error: "Queue unavailable" }); }
  });
  app.post("/api/fulfillment/kitchen-access", async (req: any, res) => {
    if (!req.fulfillmentActor.manager) return res.status(403).json({ error: "Manager required" });
    const uid = String(req.body?.uid || "").trim();
    if (!uid || uid.length > 128 || typeof req.body?.enabled !== "boolean")
      return res.status(400).json({ error: "Valid UID and enabled required" });
    try {
      const user = await admin.auth().getUser(uid);
      if (user.disabled) return res.status(409).json({ error: "Account disabled" });
      await admin.auth().setCustomUserClaims(uid, { ...user.customClaims, orderKitchen: req.body.enabled });
      return res.json({ ok: true });
    } catch { return res.status(404).json({ error: "Account could not be updated" }); }
  });
  app.post("/api/fulfillment/advance", async (req: any, res) => {
    const id = String(req.body?.id || "");
    const expected = String(req.body?.expected || "");
    if (!id || id.length > 200 || !["paid", "preparing", "onTheWay"].includes(expected))
      return res.status(400).json({ error: "Invalid transition" });
    try {
      let next: FulfillmentStage | null = null;
      const ref = adminDb!.collection("appData").doc("shared_company_data");
      await adminDb!.runTransaction(async tx => {
        const [root, orders, invoices] = await Promise.all([
          tx.get(ref), readShard("orders", adminShardReader((r) => tx.get(r))), readShard("invoices", adminShardReader((r) => tx.get(r))),
        ]);
        if (!root.exists) throw new Error("UNAVAILABLE");
        const lists = (["orders", "invoices"] as const).map((key, index) => {
          const shard = index === 0 ? orders : invoices;
          const values = shard.exists ? shard.value : root.data()?.[key];
          if (!Array.isArray(values)) throw new Error("UNAVAILABLE");
          return { key, values };
        });
        const matches = lists.flatMap(list => list.values.filter((o: any) => String(o?.id || "") === id));
        if (!matches.length || matches.some(o => fulfillmentStage(o) !== expected)) throw new Error("CONFLICT");
        next = nextFulfillmentStage(expected as FulfillmentStage);
        if (!next) throw new Error("CONFLICT");
        const at = new Date().toISOString();
        for (const { key, values } of lists) {
          if (!values.some((o: any) => String(o?.id || "") === id)) continue;
          const updated = values.map((o: any) => String(o?.id || "") === id
            ? { ...o, fulfillmentStage: next, fulfillmentUpdatedAt: at } : o);
          writeShardsInTransaction(tx, sharedShardDoc, { [key]: updated }, new Map([["orders", orders], ["invoices", invoices]]));
          tx.set(ref, { [key]: [] }, { merge: true });
        }
      });
      _appDataCache = null; _appDataCacheTime = 0; clearSharedDataCaches();
      orderLiveInvoices = null;
      // Dispatch through the existing live activity pipeline after the committed write.
      void readOrdersShardStrict().then(orders => dispatchOrderLiveActivities(orders)).catch(() => undefined);
      return res.json({ stage: next });
    } catch (error) {
      return res.status(error instanceof Error && error.message === "CONFLICT" ? 409 : 503)
        .json({ error: "Transition unavailable; refresh the queue" });
    }
  });


  /*
   * نقطة خفيفة تعرض بصمة البناء الحالية: هي الحقيقة الوحيدة التي يقارنها العميل بثابت
   * الحزمة (__BUILD_ID__)، وتُكتب في dist/build-id.json عند البناء.
   */
  let cachedBuildId = "";
  const currentBuildId = () => {
    if (cachedBuildId) return cachedBuildId;
    try {
      cachedBuildId = String(JSON.parse(fs.readFileSync(path.join(process.cwd(), "dist", "build-id.json"), "utf8")).build || "");
    } catch { cachedBuildId = ""; }
    if (!cachedBuildId) cachedBuildId = process.env.BUILD_ID || "dev";
    return cachedBuildId;
  };
  app.get("/api/version", (_req, res) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
    res.json({ build: currentBuildId() });
  });

  // 1. Track Orders
  app.get("/api/appdata", adminRateLimit, adminAuthOnly, async (req, res) => {
  try {
    const d = await getAppDataRef();
    return await sendCompressedReadOnlyJson(req, res, d.exists() ? d.data() : {});
  } catch(e) {
    res.status(500).json({});
  }
});

app.patch("/api/appdata", adminRateLimit, adminAuthOnly, async (req, res) => {
  try {
    await updateAppData(req.body);
    res.json({ success: true });
  } catch(e) {
    res.status(500).json({});
  }
});

app.get("/api/debug/order/:id", adminRateLimit, adminAuthOnly, async (req, res) => {
    try {
      const dbData = await getAppDataRef();
      const data = dbData.exists() ? dbData.data() : {};
      const order = (data.orders || []).find((o: any) => o.id === req.params.id) 
                 || (data.invoices || []).find((i: any) => i.id === req.params.id);
      res.json(order || { error: "not found" });
    } catch(e) {
      res.status(500).json({ error: String(e) });
    }
  });

  app.post("/api/order-live-activity/register", orderLiveRegisterLimiter, async (req, res) => {
    try {
      await registerOrderLiveActivity({
        phone: String(req.body?.phone || ""), orderId: String(req.body?.orderId || ""),
        activityId: String(req.body?.activityId || ""), token: String(req.body?.token || ""),
        language: req.body?.language === "en" ? "en" : "ar", deviceId: String(req.body?.deviceId || ""),
        caller: orderLiveCaller(req),
      });
      res.json({ ok: true });
    } catch (error: any) {
      const failure = liveActivityRegistrationFailure(String(error?.message || ""));
      if (failure.retryAfter) res.set("Retry-After", String(failure.retryAfter));
      res.status(failure.status).json({ ok: false, error: failure.error, ...(failure.code ? { code: failure.code } : {}) });
    }
  });

  app.post("/api/order-live-activity/unregister", orderLiveUnregisterLimiter, async (req, res) => {
    try {
      await unregisterOrderLiveActivity(req.body?.activityId, req.body?.token);
      res.json({ ok: true });
    } catch (error) {
      console.warn("[OrderLive] unregister failed:", error);
      res.status(503).json({ ok: false, error: "Live Activity unregister unavailable" });
    }
  });

  app.post("/api/order-live-activity/start-token", orderLiveRegisterLimiter, async (req, res) => {
    try {
      await registerOrderLiveStartToken({
        phone: String(req.body?.phone || ""), orderId: String(req.body?.orderId || ""),
        token: String(req.body?.token || ""), fcmToken: String(req.body?.fcmToken || ""),
        deviceId: String(req.body?.deviceId || ""), registrationId: String(req.body?.registrationId || ""),
        language: req.body?.language === "en" ? "en" : "ar", os: req.body?.os, caller: orderLiveCaller(req),
      });
      res.json({ ok: true });
    } catch (error: any) {
      const failure = liveActivityRegistrationFailure(String(error?.message || ""));
      if (failure.retryAfter) res.set("Retry-After", String(failure.retryAfter));
      res.status(failure.status).json({ ok: false, error: failure.error, ...(failure.code ? { code: failure.code } : {}) });
    }
  });

  app.post("/api/order-live-activity/start-token/remove", orderLiveUnregisterLimiter, async (req, res) => {
    try {
      await removeOrderLiveStartToken(req.body?.deviceId, req.body?.token, req.body?.fcmToken, req.body?.registrationId);
      res.json({ ok: true });
    } catch (error) {
      console.warn("[OrderLive] start token removal failed:", error);
      res.status(503).json({ ok: false, error: "Live Activity unregister unavailable" });
    }
  });

  app.post("/api/order-live-activity/start-token/hide", orderLiveUnregisterLimiter, async (req, res) => {
    try {
      await hideOrderLiveStartToken(req.body?.deviceId, req.body?.fcmToken, req.body?.orderId);
      res.json({ ok: true });
    } catch (error) {
      console.warn("[OrderLive] Android hide sync failed:", error);
      res.status(503).json({ ok: false, error: "Live Activity hide sync unavailable" });
    }
  });

  // The widgets' own key: given on the Live Activity's proof, opens the words-only reading, withdrawn on sign-out.
  const widgetAnswer = (res: any, answer: { status: number; body?: object }) => answer.body ? res.status(answer.status).json(answer.body) : res.status(answer.status).end();
  app.post("/api/widget/enroll", orderLiveRegisterLimiter, async (req, res) => {
    try {
      const phone = cleanPhone(String(req.body?.phone || ""));
      const orderId = String(req.body?.orderId || "").trim();
      if (phone.length !== 8 || !orderId) return res.status(400).json({ ok: false, error: "Invalid registration" });
      await assertOrderLiveOwner(phone, orderId, orderLiveCaller(req));
      orderGlancePushes.add(orderLivePhoneHash(phone));
      widgetAnswer(res, await orderGlance.enroll({ key: req.body?.key, owner: orderLivePhoneHash(phone), language: req.body?.language, deviceId: req.body?.deviceId, device: req.body?.device }));
    } catch (error: any) {
      const failure = liveActivityRegistrationFailure(String(error?.message || ""));
      if (failure.retryAfter) res.set("Retry-After", String(failure.retryAfter));
      res.status(failure.status).json({ ok: false, error: failure.error });
    }
  });
  app.post("/api/widget/snapshot", orderWidgetLimiter, async (req, res) => {
    const key = glanceBearer(req.headers.authorization);
    if (!key) return res.status(401).end();
    if (orderWidgetReads.exhausted(glanceSha(key))) return res.status(429).end();
    orderWidgetReads.spend(glanceSha(key));
    try {
      widgetAnswer(res, await orderGlance.snapshot(key, { known: req.body?.known, push: req.body?.push, fcm: req.body?.fcm }));
    } catch (error) {
      console.warn("[Widgets] reading failed:", error);
      res.status(503).end();
    }
  });
  app.post("/api/widget/revoke", orderLiveUnregisterLimiter, async (req, res) => {
    try {
      widgetAnswer(res, await orderGlance.revoke(glanceBearer(req.headers.authorization)));
    } catch (error) {
      console.warn("[Widgets] revoke failed:", error);
      res.status(503).end();
    }
  });

  // Called by an Eventarc trigger on the orders and invoices documents, and by the heartbeat task, both signed as the
  // trigger service account. They only ask the server to read what is stored, so the body is ignored.
  app.post(["/api/order-live-activity/events", "/api/order-live-activity/heartbeat"], orderLiveTriggerOnly, async (_req, res) => {
    try {
      await runOrderLiveDispatch();
      res.status(204).end();
    } catch (error) {
      console.warn("[OrderLive] dispatch failed:", error);
      res.status(503).end(); // Eventarc and Cloud Tasks deliver again
    }
  });

  // The Android app polls this for its ongoing notification: the status words only, never an amount or a name.
  app.post("/api/order-live-activity/state", orderLiveStateLimiter, async (req, res) => {
    const phone = cleanPhone(String(req.body?.phone || ""));
    if (phone.length !== 8) return res.status(400).json({ ok: false, error: "Invalid registration" });
    try {
      const orders = await readOrdersShardStrict();
      if (!isUsableOrdersRead(orders)) return res.status(503).json({ ok: false, error: "Unavailable" });
      res.json({ ok: true, ...orderLiveReading(orders, await loadOrderLiveInvoices(), phone, req.body?.language, String(req.body?.follow || "").slice(0, 80), cleanPhone, orderReference) });
    } catch (error) {
      console.warn("[OrderLive] state read failed:", error);
      res.status(503).json({ ok: false, error: "Unavailable" });
    }
  });

  app.get("/api/track-orders", async (req, res) => {
    const { phone, order_id } = req.query;
    if (!phone && !order_id) {
      return res
        .status(400)
        .json({ error: "Phone number or Order ID required" });
    }
    // The page asks about the same order every few seconds; only a new number or order counts.
    if (!trackLookups.allows(orderLiveCaller(req), `${phone ? cleanPhone(phone) : ""}|${String(order_id || "").trim().toUpperCase()}`)) {
      res.set("Retry-After", String(LIVE_ACTIVITY_WINDOW_MS / 1000));
      return res.status(429).json({ error: "محاولات كثيرة، جرّب بعد شوي" });
    }
    // Whose order it is: the searched phone, or the phone the split page sends along.
    const viewerPhones = [phone, req.headers["x-viewer-phone"]]
      .map((value) => cleanPhone(String(value || "")))
      .filter((value) => value.length === 8);

    try {
      const cleanQueryPhone = phone ? cleanPhone(phone) : null;

      const appData = await getAppDataForKeys(["orders", "invoices", "customers", "products", "supplierCopies"]);

      const allOrdersOriginal = appData.orders || [];
      const now = Date.now();
      const TIMEOUT = 90 * 60 * 1000;
      let expiredIds: string[] = [];

      allOrdersOriginal.forEach((o: any) => {
        if (o.status === "قيد تجميع القطية" && o.createdAt) {
          const created = new Date(o.createdAt).getTime();
          if (now - created > TIMEOUT) {
            expiredIds.push(o.id);
          }
        }
      });

      if (expiredIds.length > 0) {
        console.log(`[SPLIT] Timing out expired split payments: ${expiredIds.join(", ")}`);
        await updateAppDataAtomically((current) => {
          const updatedOrders = (current.orders || []).map((o: any) => {
            if (expiredIds.includes(o.id) && o.status === "قيد تجميع القطية") {
               return { ...o, status: "ملغي - انتهى وقت القطية" };
            }
            return o;
          });
          return { orders: updatedOrders };
        });
      }

      const customers = appData.customers || [];
      const matchingCustomerIds = customers
        .filter(
          (c: any) =>
            cleanQueryPhone &&
            c?.isDeleted !== true &&
            c?.deleted !== true &&
            cleanPhone(c.phone || c.customerPhone) === cleanQueryPhone,
        )
        .map((c: any) => c.id);

      // Merge the durable top-level invoice mirror with the shared invoice shard.
      // Fresh invoices created in Admin can reach this mirror before the large shard
      // write finishes; without this merge they temporarily disappear from Track.
      const mirroredInvoices = await loadMirroredInvoicesForTracking(
        phone,
        order_id,
        matchingCustomerIds,
      );
      const invoicesById = new Map<string, any>();
      [...(appData.invoices || []), ...mirroredInvoices].forEach((inv: any) => {
        if (!inv) return;
        const key = String(inv.invoiceId || inv.id || "").trim().toUpperCase();
        if (!key) return;
        const previous = invoicesById.get(key);
        const currentDeleted = inv?.isDeleted === true || inv?.deleted === true;
        const previousDeleted = previous?.isDeleted === true || previous?.deleted === true;

        // A shared-data soft-delete is a tombstone. Never let an older durable mirror
        // resurrect that invoice in customer tracking just because the mirror still exists.
        if (previousDeleted && !currentDeleted) return;

        if (
          !previous ||
          currentDeleted ||
          trackingDocTimestamp(inv) > trackingDocTimestamp(previous)
        ) {
          invoicesById.set(key, { ...inv, isInvoice: true });
        }
      });
      const allInvoices = Array.from(invoicesById.values());

      console.log(
        `DEBUG: Tracking orders for ${cleanQueryPhone} or order_id ${order_id}. Total shared orders: ${allOrdersOriginal.length}, invoices: ${allInvoices.length} (mirror: ${mirroredInvoices.length})`,
      );

      // Filter function
      const openedByOwner = new Set<any>();
      const filterFn = (item: any) => {
        if (!item || item?.isDeleted === true || item?.deleted === true) return false;

        let match = false;
        if (cleanQueryPhone) {
          const itemPhone = cleanPhone(
            item.customerPhone ||
              item.phone ||
              (item.address && item.address.phone),
          );

          // If the invoice/order carries its own phone snapshot, that historical value
          // is authoritative. Only fall back to customerId for legacy records that have
          // no phone at all. This prevents a deleted/changed old customer number from
          // leaking records into another customer's Track screen.
          match = itemPhone
            ? itemPhone === cleanQueryPhone
            : Boolean(item.customerId && matchingCustomerIds.includes(item.customerId));

          // Allow participants in split payments to see it
          if (!match && item.splitPayments && Array.isArray(item.splitPayments)) {
            match = item.splitPayments.some((p: any) => cleanPhone(p.phone) === cleanQueryPhone);
          }

          // Allow participants in roulette to see it
          if (!match && item.splitParticipants && Array.isArray(item.splitParticipants)) {
            match = item.splitParticipants.some((p: any) => cleanPhone(p.phone) === cleanQueryPhone);
          }
        }
        if (match) openedByOwner.add(item);
        if (!match && order_id) {
          let qid = String(order_id).trim().toUpperCase();
          
          let last4Match = "";
          if (qid.startsWith("ORD-") && qid.length >= 7) {
            last4Match = qid.replace("ORD-", "");
          } else if (qid.length === 4) {
            last4Match = qid;
          }

          // Compare only ids the record actually has: String(undefined) is
          // "UNDEFINED", so ?order_id=undefined used to match every order that has
          // no invoice id and return all customers' names, phones and addresses.
          const idOf = (value: any) =>
            value === undefined || value === null ? "" : String(value).toUpperCase();
          const itemId = idOf(item.id);
          const linkedInvoiceId = idOf(item.linkedInvoiceId);
          const invoiceId = idOf(item.invoiceId);

          match =
            !!qid &&
            ((!!itemId && itemId === qid) ||
              (!!linkedInvoiceId && linkedInvoiceId === qid) ||
              (!!invoiceId && invoiceId === qid) ||
              (!!last4Match && !!itemId && itemId.endsWith(last4Match)) ||
              (!!last4Match && !!invoiceId && invoiceId.endsWith(last4Match)) ||
              (!!last4Match && !!linkedInvoiceId && linkedInvoiceId.endsWith(last4Match)));

          if (!match && qid.includes("-S-")) {
            const base = qid.split("-S-")[0];
            match = !!base && !!itemId && itemId === base;
          }
          if (match && orderOwnerPhones(item, cleanPhone).some((owner) => viewerPhones.includes(owner))) openedByOwner.add(item);
        }
        return match;
      };

      const matchedOrders = allOrdersOriginal.filter(filterFn);
      const matchedInvoices = allInvoices.filter(filterFn);
      const allMatched = [...matchedOrders, ...matchedInvoices];
      console.log(
        `DEBUG: Found matched orders: ${matchedOrders.length}, invoices: ${matchedInvoices.length}`,
      );

      const finalOrders = allMatched;

      // Calculate loyalty points from paid active invoices only, matching the Admin customer source.
      let points = 0;
      if (cleanQueryPhone) {
        const isPaid = (status?: string, paymentStatus?: string) => {
          const s = String(status || "").toLowerCase();
          const ps = String(paymentStatus || "").toLowerCase();
          return ps === 'paid' || s === 'paid' || s.includes('تم الدفع') || s.includes('تم التوصيل') || s === 'delivered' || s === 'completed' || s.includes('جاهز للتوصيل');
        };

        const activeInvoicesForPoints = allInvoices.filter((inv: any) => {
          const ph = cleanPhone(inv.customerPhone || inv.phone || "");
          return ph === cleanQueryPhone && isPaid(inv.status, inv.paymentStatus) && inv.deleted !== true && inv.isDeleted !== true;
        });
        const invoicesTotal = activeInvoicesForPoints.reduce((sum: number, inv: any) => sum + (Number(inv.total || inv.totalAmount || inv.amount || 0)), 0);

        points = Math.round(invoicesTotal);
      }

      // Sort by date descending
      finalOrders.sort((a: any, b: any) => {
        const dateA = new Date(a.createdAt || a.date || 0).getTime();
        const dateB = new Date(b.createdAt || b.date || 0).getTime();
        return dateB - dateA;
      });

      const isGlobalFreeDelivery = appData.settings?.isFreeDelivery === true;
      const freeDeliveryThreshold = Number(
        appData.settings?.freeDeliveryThreshold ||
          appData.settings?.freeDeliveryLimit ||
          0,
      );

      console.log(
        `DEBUG TrackOrders: Phone=${cleanQueryPhone}, GlobalFree=${isGlobalFreeDelivery}, Threshold=${freeDeliveryThreshold}`,
      );

      let needsPersistence = false;
      const populatedOrders = finalOrders.map((o: any) => {
        // Healing Logic: If paymentStatus is paid but status is stuck in split/roulette mode, auto-fix it
        if ((o.paymentStatus === 'paid' || o.status === 'paid' || (o.splitPayments && o.splitPayments.filter((sp:any) => sp.status === 'paid').reduce((sum:number, sp:any) => sum + (Number(sp.amount) || 0), 0) >= (Number(o.total) || 0) - 0.005)) && 
            (o.status === "قيد تجميع القطية" || o.status === "بانتظار الدفع" || o.status === "جديد")) {
          o.status = "تم الدفع بنجاح";
          o.paymentStatus = "paid";
          needsPersistence = true;
          
          if (!o.paidAt) {
             o.paidAt = new Date().toISOString();
          }

          // Add points to customer if healing for the first time
          const cPhone = cleanPhone(o.customerPhone);
          const cIdx = customers.findIndex((c: any) => cleanPhone(c.phone) === cPhone);
          if (cIdx !== -1) {
             const prevPoints = Number(customers[cIdx].loyaltyPoints) || 0;
             customers[cIdx].loyaltyPoints = prevPoints + (Number(o.total) || 0);
             if (cPhone === cleanQueryPhone) {
                 points = customers[cIdx].loyaltyPoints;
             }
          }

          console.log(`[HEALING] Order ${o.id} auto-corrected to paid status during tracking`);
        }
        
        const oDeliveryFeeOriginal = Number(
          o.deliveryFee ?? o.deliveryInfo?.finalPrice ?? 0,
        );
        const oTotalOriginal = Number(o.total ?? o.totalAmount ?? 0);
        const itemsTotalValue = Math.max(
          0,
          oTotalOriginal - oDeliveryFeeOriginal,
        );

        let shouldBeFree =
          o.isFreeDelivery || isGlobalFreeDelivery || o.deliveryType === "free";

        // Apply threshold dynamically even for old orders if tracked now
        if (
          !shouldBeFree &&
          freeDeliveryThreshold > 0 &&
          itemsTotalValue >= freeDeliveryThreshold
        ) {
          shouldBeFree = true;
        }

        const finalDeliveryFee = shouldBeFree ? 0 : oDeliveryFeeOriginal;
        const finalTotal = shouldBeFree ? itemsTotalValue : oTotalOriginal;

        let custName = o.customerName;
        let custPhone = o.customerPhone || o.phone;
        let custAddress = o.address;

        if (!custAddress || custAddress === "غير محدد" || custAddress === "") {
          if (o.deliveryInfo && o.deliveryInfo.zoneName) {
            custAddress = o.deliveryInfo.zoneName;
          }
        }

        const products = [
          ...(appData.products || []),
          ...(appData.supplierCopies || []),
        ];
        const populatedItems = (o.items || []).map((item: any) => {
          const prod = products.find(
            (p: any) => p.id === item.productId || p.id === item.id,
          );
          return {
            ...item,
            productName:
              item.productName ||
              item.name ||
              (prod ? prod.name : "منتج غير معروف"),
            name:
              item.name ||
              item.productName ||
              (prod ? prod.name : "منتج غير معروف"),
            price:
              item.price !== undefined
                ? item.price
                : item.priceAtTime !== undefined
                  ? item.priceAtTime
                  : prod
                    ? prod.price
                    : 0,
            image: item.image || (prod ? prod.image || prod.imageUrl : null),
          };
        });

        if (
          o.customerId &&
          (!custName ||
            !custPhone ||
            !custAddress ||
            custAddress === "غير محدد" ||
            custAddress === "")
        ) {
          const c = customers.find((cust: any) => cust.id === o.customerId);
          if (c) {
            custName = custName || c.name || c.customerName;
            custPhone = custPhone || c.phone || c.customerPhone;
            if (
              !custAddress ||
              custAddress === "غير محدد" ||
              custAddress === ""
            ) {
              custAddress =
                typeof c.address === "object"
                  ? c.address?.region || "غير محدد"
                  : c.address || "غير محدد";
            }
          }
        }

        // Keep the full address object so the split page can display it
        const resolvedAddress =
          typeof custAddress === "object" && custAddress !== null
            ? custAddress
            : custAddress || "غير محدد";

        return {
          ...o,
          items: populatedItems,
          customerName: custName,
          customerPhone: custPhone,
          address: resolvedAddress,
          customerPoints: points,
          isFreeDelivery: shouldBeFree,
          deliveryType: shouldBeFree ? "free" : o.deliveryType,
          deliveryFee: finalDeliveryFee,
          total: finalTotal,
        };
      });

      if (needsPersistence) {
        // Find updated orders and merge into allOrders (which includes orders not being tracked)
        const mergedOrders = (appData.orders || []).map(o => {
          const match = populatedOrders.find(po => po.id === o.id);
          if (match && match.paymentStatus === 'paid') {
             return { ...o, status: match.status, paymentStatus: match.paymentStatus, paidAt: match.paidAt };
          }
          return o;
        });
        await updateAppData({ orders: mergedOrders, customers: customers });
      }

      // Same order as finalOrders, one for one.
      const visibleOrders = populatedOrders.map((order: any, index: number) =>
        openedByOwner.has(finalOrders[index]) ? order : limitTrackedOrder(order, order_id));
      return await sendCompressedReadOnlyJson(req, res, visibleOrders);
    } catch (error) {
      console.error("Error tracking orders:", error);
      res.status(500).json({ error: "Failed to fetch orders" });
    }
  });

  // 2. Regions
  app.get("/api/regions", async (req, res) => {
    try {
      const data = await getDisplayData();
      return await sendCompressedReadOnlyJson(req, res, data.zones || []);
    } catch (error) {
      console.error("Error fetching regions:", error);
      res.status(500).json({ error: "Failed to fetch regions" });
    }
  });

  // Admin Zones Management
  app.post("/api/admin/zones", async (req, res) => {
    try {
      const { name, finalPrice } = req.body;
      const docRef = doc(db, "appData", "shared_company_data");
      const d = await getAppDataRef();
      const appData = d.data() || {};
      const zones = appData.zones || [];

      const newZone = {
        id: "ZONE-" + Date.now().toString(36),
        name,
        finalPrice: Number(finalPrice) || 0,
        cost: Number(finalPrice) || 0,
        deliveryFee: Number(finalPrice) || 0,
        price: Number(finalPrice) || 0,
        deliveryPrice: Number(finalPrice) || 0,
      };

      zones.push(newZone);
      await updateAppData({ zones });
      res.status(201).json(newZone);
    } catch (e) {
      console.error("Error creating zone:", e);
      res.status(500).json({ error: "Failed to create zone" });
    }
  });

  app.patch("/api/admin/zones/:id", async (req, res) => {
    try {
      const { id } = req.params;
      const { name, finalPrice } = req.body;
      const docRef = doc(db, "appData", "shared_company_data");
      const d = await getAppDataRef();
      const appData = d.data() || {};
      const zones = appData.zones || [];

      const index = zones.findIndex((z: any) => z.id === id);
      if (index === -1)
        return res.status(404).json({ error: "Zone not found" });

      zones[index] = {
        ...zones[index],
        ...(name && { name }),
        ...(finalPrice !== undefined && {
          finalPrice: Number(finalPrice),
          cost: Number(finalPrice),
          deliveryFee: Number(finalPrice),
          price: Number(finalPrice),
          deliveryPrice: Number(finalPrice),
        }),
      };

      await updateAppData({ zones });
      res.json(zones[index]);
    } catch (e) {
      console.error("Error updating zone:", e);
      res.status(500).json({ error: "Failed to update zone" });
    }
  });

  app.delete("/api/admin/zones/:id", async (req, res) => {
    try {
      const { id } = req.params;
      const docRef = doc(db, "appData", "shared_company_data");
      const d = await getAppDataRef();
      const appData = d.data() || {};
      const zones = appData.zones || [];

      const newZones = zones.filter((z: any) => z.id !== id);
      await updateAppData({ zones: newZones });
      res.json({ success: true });
    } catch (e) {
      console.error("Error deleting zone:", e);
      res.status(500).json({ error: "Failed to delete zone" });
    }
  });

  // Admin: Update Store Status
  app.patch("/api/admin/settings/storeStatus", async (req, res) => {
    try {
      const payload = req.body || {};
      const opening = payload.openingHours || payload.workingHours || payload.hours;
      await updateAppData({
        "settings.storeStatus": payload,
        "storeStatus": payload,
        ...(opening ? { "workingHours": opening, "openingHours": opening } : {})
      });
      res.json({ success: true });
    } catch (e) {
      console.error("Error updating store status:", e);
      res.status(500).json({ error: "Failed to update store status" });
    }
  });

  // Account deletion REQUEST (Apple 5.1.1(v)). Customers have a phone-keyed
  // profile (customers + diwaniya membership + loyalty points). This only
  // records a pending request; nothing is deleted or changed automatically and
  // the owner processes it within 30 days. Same reply for every phone so the
  // endpoint cannot be used to learn who is a customer.
  const ACCOUNT_DELETION_MESSAGE = "سجلنا طلب حذف حسابك. نحذف بياناتك خلال 30 يومًا، وقد نحتفظ بسجلات الطلبات المطلوبة للمحاسبة بدون ربطها بك.";
  const accountDeletionRateLimit = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "طلبات كثيرة. جرّب بعد 15 دقيقة." },
  });
  app.post("/api/account/deletion-request", accountDeletionRateLimit, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const phone = cleanPhone(req.body?.phone);
    if (phone.length !== 8) return res.status(400).json({ error: "رقم الجوال غير صحيح." });
    try {
      let created = false;
      const ok = await updateAppDataAtomically((current: any) => {
        const existing = Array.isArray(current.accountDeletionRequests) ? current.accountDeletionRequests : [];
        if (existing.some((r: any) => r?.phone === phone && r?.status === "pending")) return null;
        const hasProfile = (Array.isArray(current.customers) ? current.customers : []).some(
          (c: any) => cleanPhone(c?.phone) === phone,
        );
        created = true;
        return {
          accountDeletionRequests: [
            ...existing,
            {
              id: "DEL-" + Date.now().toString(36),
              phone,
              hasProfile,
              status: "pending",
              requested_at: new Date().toISOString(),
              source: "customer_app",
            },
          ],
        };
      }, []);
      if (!ok) throw new Error("save failed");
      return res.json({ success: true, created, message: ACCOUNT_DELETION_MESSAGE });
    } catch (e) {
      console.error("[ACCOUNT_DELETION] failed:", e);
      return res.status(500).json({ error: "تعذر تسجيل الطلب حالياً. حاول مرة أخرى." });
    }
  });

  // Owner-only list of pending deletion requests (30-day follow-up).
  app.get("/api/admin/account-deletion-requests", adminRateLimit, adminAuthOnly, async (_req, res) => {
    try {
      const d = await getAppDataRef();
      res.json(((d.exists() ? d.data() : {}) as any).accountDeletionRequests || []);
    } catch (e) {
      res.status(500).json({ error: "Failed to fetch requests" });
    }
  });

  // App Store review coupon. Feature is OFF unless REVIEW_COUPON_CODE is set
  // (min 8 chars, A-Z/0-9/-/_ only). It gives a 100% discount (items + delivery)
  // so Apple's reviewer can place a full order without a real payment.
  // The code is never stored in git; the order is flagged and labelled.
  const getReviewCouponCode = (): string => {
    const raw = String(process.env.REVIEW_COUPON_CODE || "").trim().toUpperCase();
    return /^[A-Z0-9_-]{8,40}$/.test(raw) ? raw : "";
  };
  const isReviewCouponCode = (input: any): boolean => {
    const configured = getReviewCouponCode();
    return Boolean(configured) && String(input || "").trim().toUpperCase() === configured;
  };

  // Validate Promo Code
  app.post("/api/validate-promo", async (req, res) => {
    const { code } = req.body;
    if (!code) return res.status(400).json({ error: "Code is required" });

    if (isReviewCouponCode(code)) {
      return res.json({
        success: true,
        promo: { code: String(code).trim().toUpperCase(), type: "free", value: 100, discountValue: 100 },
      });
    }

    try {
      const d = await getAppDataRef();
      if (!d.exists()) return res.status(404).json({ error: "No data found" });

      const data = d.data();
      const promo = (data.promocodes || []).find(
        (p: any) =>
          p.code.toUpperCase() === code.trim().toUpperCase() && p.isActive,
      );

      if (promo) {
        res.json({
          success: true,
          promo: {
            code: promo.code,
            type: promo.type, // 'percentage' or 'flat'
            value: promo.value || promo.discountValue,
            discountValue: promo.discountValue || promo.value,
          },
        });
      } else {
        res.json({ success: false, error: "كوبون غير صالح أو انتهت صلاحيته" });
      }
    } catch (e) {
      console.error("Error validating promo:", e);
      res.status(500).json({ error: "Internal server error" });
    }
  });

  // 3. Settings (fallback to shared_company_data)
  app.get("/api/settings", async (req, res) => {
    try {
      let settings: any = {};
      const data = await getDisplayData();
      if (data) {
        settings = data.settings || {};
        const rootGeofenceDistance =
          data.squadGeofenceDistance ??
          data.diwaniyaGeofenceDistance ??
          data.geofenceDistance ??
          data.radarDistance ??
          data.radarGeofenceDistance;
        if (rootGeofenceDistance !== undefined && settings.squadGeofenceDistance === undefined) {
          settings.squadGeofenceDistance = rootGeofenceDistance;
        }
        if (settings.squadGeofenceDistance !== undefined) {
          settings.diwaniyaGeofenceDistance = settings.diwaniyaGeofenceDistance ?? settings.squadGeofenceDistance;
          settings.geofenceDistance = settings.geofenceDistance ?? settings.squadGeofenceDistance;
          settings.radarDistance = settings.radarDistance ?? settings.squadGeofenceDistance;
          settings.radarGeofenceDistance = settings.radarGeofenceDistance ?? settings.squadGeofenceDistance;
        }
        settings.loyaltyTiers = data.loyaltyTiers || [];
        settings.squadTiers = data.squadTiers || [];
        settings.diwaniyaTiers = data.diwaniyaTiers || data.squadTiers || [];
        settings.loyaltySettings = data.loyaltySettings || {};
        settings.productCategories = data.productCategories || settings.productCategories || [];
        settings.menuCategories = data.menuCategories || settings.menuCategories || [];

        // Ensure storeStatus and workingHours are attached
        const mergedStoreStatus = data.settings?.storeStatus || data.storeStatus || settings.storeStatus || {};
        const mergedOpeningHours = data.openingHours || data.workingHours || mergedStoreStatus?.openingHours || mergedStoreStatus?.workingHours;
        if (mergedOpeningHours && typeof mergedOpeningHours === "object") {
          mergedStoreStatus.openingHours = mergedOpeningHours;
          mergedStoreStatus.workingHours = mergedOpeningHours;
        }
        settings.storeStatus = mergedStoreStatus;

        // Include company info from root if it exists
        if (data.info) {
          settings = { ...settings, ...data.info };
        }

        // Fallback for phone numbers: check multiple possible sources
        if (!settings.companyPhone) {
          const fallback =
            settings.whatsapp ||
            settings.phone ||
            (settings.restaurantNumbers && settings.restaurantNumbers[0]);
          if (fallback) {
            settings.companyPhone = fallback;
          }
        }
      }
      return await sendCompressedReadOnlyJson(req, res, settings);
    } catch (error) {
      console.error("Error fetching settings:", error);
      res.status(500).json({ error: "Failed to fetch settings" });
    }
  });

  app.patch("/api/admin/settings/loyaltyTiers", async (req, res) => {
    try {
      const { tiers } = req.body;
      const docRef = doc(db, "appData", "shared_company_data");
      await setDoc(docRef, { loyaltyTiers: tiers }, { merge: true });
      res.json({ success: true });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  app.patch("/api/admin/settings/squadTiers", async (req, res) => {
    try {
      const { tiers } = req.body;
      const docRef = doc(db, "appData", "shared_company_data");
      await setDoc(docRef, { squadTiers: tiers }, { merge: true });
      res.json({ success: true });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  app.patch("/api/admin/settings/squadGeofenceDistance", async (req, res) => {
    try {
      const { distance } = req.body;
      const docRef = doc(db, "appData", "shared_company_data");
      const normalizedDistance = Math.max(10, Math.min(100, Math.round(Number(distance) || 100)));
      await setDoc(docRef, { 
        squadGeofenceDistance: normalizedDistance,
        settings: { 
          squadGeofenceDistance: normalizedDistance 
        } 
      }, { merge: true });
      res.json({ success: true });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  app.patch("/api/admin/settings/loyaltySettings", async (req, res) => {
    try {
      const { settings } = req.body;
      const docRef = doc(db, "appData", "shared_company_data");
      await setDoc(docRef, { loyaltySettings: settings }, { merge: true });
      res.json({ success: true });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  // 4. Customers
  app.get("/api/squad-gamification", async (req, res) => {
    let { phone, squadId } = req.query;
    try {
      const data = await getDisplayData(["squads", "customers", "orders"], SQUAD_DISPLAY_TTL_MS);
      const squads = data.squads || [];
      // membersList / squadIds may be stored corrupted (JSON string / index map) —
      // module-level toArray/toMembersArray recover them before iterating.
      const customers = data.customers || [];
      const customerByPhone = new Map<string, any>();
      customers.forEach((customer: any) => {
        const phoneKey = cleanPhone(customer?.phone || "");
        if (phoneKey) customerByPhone.set(phoneKey, customer);
      });
      const squadTiersForPublic = Array.isArray(data.squadTiers) ? data.squadTiers : [];
      const getTierForPoints = (points: number) => {
        return [...squadTiersForPublic]
          .sort((a: any, b: any) => Number(a.minPoints ?? a.points ?? a.requiredPoints ?? 0) - Number(b.minPoints ?? b.points ?? b.requiredPoints ?? 0))
          .reverse()
          .find((tier: any) => points >= Number(tier.minPoints ?? tier.points ?? tier.requiredPoints ?? 0));
      };
      
      const enrichedSquads = squads.map((sq: any) => {
         let teamPoints = 0;
         const mappedMembers = toMembersArray(sq.membersList).map((m: any) => {
             const cust = customerByPhone.get(cleanPhone(m.phone));
             const realPoints = cust ? (cust.loyaltyPoints !== undefined ? cust.loyaltyPoints : (cust.points || 0)) : (m.points || 0);
             teamPoints += realPoints;
             return { ...m, orderCount: realPoints, points: realPoints };
         }).sort((a: any, b: any) => (b.points || 0) - (a.points || 0));
         
         const computedTier = getTierForPoints(teamPoints);
         return {
            ...sq,
            points: teamPoints,
            totalPoints: teamPoints,
            teamPoints,
            totalOrders: teamPoints,
            tier: sq.tier || computedTier?.name || "",
            tierData: computedTier || null,
            membersList: mappedMembers
         };
      });

      const topSquads = [...enrichedSquads].sort((a,b) => b.totalOrders - a.totalOrders).slice(0, 5);

      const cleanQPhone = phone ? cleanPhone(phone as string) : null;
      let joinedSquadId = squadId ? String(squadId) : null;
      let userSquads: any[] = [];

      if (cleanQPhone) {
         // Gather any customer records or settings that link this user
         const myCustomerProfile = customerByPhone.get(cleanQPhone);
         const customerSquadIds = new Set([
           ...toArray(myCustomerProfile?.squadIds).map(String),
           myCustomerProfile?.squadId ? String(myCustomerProfile.squadId) : ""
         ].filter(Boolean));

         // Find all squads the user is linked to (as member, owner, or via customer profile)
         userSquads = enrichedSquads.filter((sq: any) => {
            const isMemberInList = toMembersArray(sq.membersList).some((m: any) => cleanPhone(m.phone) === cleanQPhone);
            const isOwner = cleanPhone(sq.phone || "") === cleanQPhone || 
                            cleanPhone(sq.ownerPhone || "") === cleanQPhone || 
                            cleanPhone(sq.ownerPhoneLocal || "") === cleanQPhone;
            const isCustomerMember = customerSquadIds.has(String(sq.id));
            return isMemberInList || isOwner || isCustomerMember;
         });
         
         // If a squadId was requested, check if it's valid
         if (joinedSquadId) {
             const isMemberOfRequested = userSquads.some((sq: any) => String(sq.id) === joinedSquadId);
             // If not a member of requested, but is a member of others, maybe keep the requested one so they can view/join it.
         } else if (userSquads.length > 0) {
             // Auto-select the first one if no squadId requested
             joinedSquadId = String(userSquads[0].id);
         }
      }

      let mySquad = joinedSquadId ? enrichedSquads.find((sq: any) => String(sq.id) === String(joinedSquadId)) : null;

      let myRank = null;
      let myMemberData = null;

      if (mySquad && cleanQPhone) {
         const mySquadMembers = toMembersArray(mySquad.membersList);
         const memberIndex = mySquadMembers.findIndex((mem: any) => cleanPhone(mem.phone) === cleanQPhone);
         if (memberIndex !== -1) {
            myMemberData = { ...mySquadMembers[memberIndex], isMember: true };
            myRank = memberIndex + 1;
         } else {
             // Check if they are the owner!
             const isOwnerOfSquad = cleanPhone(mySquad.phone || "") === cleanQPhone || 
                                    cleanPhone(mySquad.ownerPhone || "") === cleanQPhone || 
                                    cleanPhone(mySquad.ownerPhoneLocal || "") === cleanQPhone;
             if (isOwnerOfSquad) {
                myMemberData = { phone: cleanQPhone, name: mySquad.king || "أنت", orderCount: 0, points: 0, isMember: true };
                myRank = 1;
             } else {
                // زائر من رابط دعوة: نعرض الديوانية مع نموذج انضمام واضح بدل اعتبارها عضوية مكتملة.
                myMemberData = { phone: cleanQPhone, name: "أنت", orderCount: 0, points: 0, isMember: false };
                myRank = mySquadMembers.length + 1;
             }
         }
      }

      // Geofencing data lookup
      const allGeofenceRequests = data.geofenceJoinRequests || [];
      const activeSquadsWithCoords = enrichedSquads
        .map((s: any) => {
          const rawLat = s.lat ?? s.latitude ?? s.location?.lat ?? s.location?.latitude;
          const rawLng = s.lng ?? s.longitude ?? s.location?.lng ?? s.location?.longitude;
          const latNum = Number(rawLat);
          const lngNum = Number(rawLng);
          if (!Number.isFinite(latNum) || !Number.isFinite(lngNum) || Math.abs(latNum) > 90 || Math.abs(lngNum) > 180) {
            return null;
          }
          return {
            ...s,
            lat: latNum,
            lng: lngNum,
            location: { ...(s.location || {}), lat: latNum, lng: lngNum },
          };
        })
        .filter(Boolean);
      
      let pendingGeofenceRequests: any[] = [];
      if (cleanQPhone) {
         // Show owner join requests for every diwaniya owned by this phone, even if another diwaniya is currently active.
         const ownedSquads = enrichedSquads.filter((sq: any) => cleanPhone(sq.phone || "") === cleanQPhone);
         const ownedSquadIds = new Set(ownedSquads.map((sq: any) => String(sq.id)));
         pendingGeofenceRequests = allGeofenceRequests
           .filter((r: any) => ownedSquadIds.has(String(r.squadId)) && r.status === "pending")
           .map((r: any) => {
             const reqSquad = ownedSquads.find((sq: any) => String(sq.id) === String(r.squadId));
             return { ...r, squadName: reqSquad?.name || r.squadName || "" };
           });
      }

      // Check user's own requests
      const myGeofenceRequests = cleanQPhone ? allGeofenceRequests.filter((r: any) => cleanPhone(r.phone) === cleanQPhone) : [];

      const allPresence = Array.isArray(data.squadPresence) ? data.squadPresence : [];
      const squadPresence = mySquad ? allPresence.filter((p: any) => String(p.squadId) === String(mySquad.id)) : [];
      const allGroupOrders = Array.isArray(data.squadGroupOrders) ? data.squadGroupOrders : [];
      const activeGroupOrder = mySquad ? allGroupOrders.find((g: any) => String(g.squadId) === String(mySquad.id) && g.status === "open") || null : null;
      // Join codes go to the owner only (the app shows them only on the owner's
      // "الكود" tab). Anyone could pass ?squadId=N and read a live code, then join
      // with it in one request, bypassing the brute-force limit on code guessing.
      const isOwnerOfMySquad = Boolean(
        mySquad && cleanQPhone && (
          cleanPhone(mySquad.phone || "") === cleanQPhone ||
          cleanPhone(mySquad.ownerPhone || "") === cleanQPhone ||
          cleanPhone(mySquad.ownerPhoneLocal || "") === cleanQPhone
        )
      );
      const tempCodes = mySquad && isOwnerOfMySquad ? (Array.isArray(data.squadTempCodes) ? data.squadTempCodes : []).filter((c: any) => String(c.squadId) === String(mySquad.id) && new Date(c.expiresAt || 0).getTime() > Date.now()) : [];
      const allSquadOrders = mySquad ? (Array.isArray(data.orders) ? data.orders : [])
        .filter((o: any) => String(o.squadId || o.squadID || "") === String(mySquad.id))
        .filter((o: any) => Array.isArray(o.items || o.cart) && (o.items || o.cart).length > 0) : [];
      const activeQatyaOrders = cleanQPhone && mySquad ? allSquadOrders
        .filter((o: any) => {
          const splitTypeValue = String(o.splitType || "").toLowerCase();
          const qatiaTypeValue = String(o.qatiaType || o.qatyaType || "").toLowerCase();
          const splitOriginValue = String(o.splitOrigin || o.qatiaOrigin || "").toLowerCase();
          const payStatus = String(o.paymentStatus || "").toLowerCase();
          const orderStatus = String(o.status || "");
          const hasDiwaniyaParticipant = [
            ...(Array.isArray(o.splitPayments) ? o.splitPayments : []),
            ...(Array.isArray(o.splitParticipants) ? o.splitParticipants : []),
          ].some((m: any) => String(m?.source || "").toLowerCase().includes("diwaniya"));
          const isDiwaniyaQatya =
            qatiaTypeValue === "diwaniya" ||
            splitOriginValue.startsWith("diwaniya") ||
            hasDiwaniyaParticipant;
          if (!isDiwaniyaQatya) return false;
          const isSplit = Boolean(splitTypeValue && splitTypeValue !== "none") || payStatus === "split" || orderStatus.includes("قطية");
          const isClosed = payStatus === "paid" || orderStatus.startsWith("تم الدفع") || orderStatus.includes("ملغي") || orderStatus.includes("انتهى");
          const participants = [
            ...(Array.isArray(o.splitPayments) ? o.splitPayments : []),
            ...(Array.isArray(o.splitParticipants) ? o.splitParticipants : []),
          ];
          const belongsToMember = participants.some((m: any) => cleanPhone(m.phone || "") === cleanQPhone)
            || toMembersArray(mySquad.membersList).some((m: any) => cleanPhone(m.phone || "") === cleanQPhone);
          return isSplit && !isClosed && belongsToMember;
        })
        .sort((a: any, b: any) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime())
        .slice(0, 3)
        .map((o: any) => {
          const paidAmount = (Array.isArray(o.splitPayments) ? o.splitPayments : [])
            .filter((p: any) => String(p.status || "").toLowerCase() === "paid")
            .reduce((sum: number, p: any) => sum + (Number(p.amount) || 0), 0);
          return {
            id: o.id,
            total: Number(o.total || 0),
            paidAmount,
            remainingAmount: Math.max(0, Number(o.total || 0) - paidAmount),
            createdAt: o.createdAt || "",
            squadId: o.squadId || o.squadID || "",
            squadName: o.squadName || mySquad.name || "",
            status: o.status || "",
          };
        }) : [];
      const squadOrders = allSquadOrders.slice(-10).reverse();
      const productCounter: Record<string, number> = {};
      squadOrders.forEach((o: any) => (o.items || o.cart || []).forEach((it: any) => { const n = it.name || it.title; if (n) productCounter[n] = (productCounter[n] || 0) + Number(it.quantity || 1); }));
      const favoriteItemName = Object.entries(productCounter).sort((a:any,b:any)=>b[1]-a[1])[0]?.[0] || "";
      const usualOrder = squadOrders[0] ? { items: squadOrders[0].items || squadOrders[0].cart || [], total: squadOrders[0].total || squadOrders[0].totalAmount || 0, orderId: squadOrders[0].id || squadOrders[0].orderId } : null;
      // No raw orders here: the app reads only the counts and the favourite item,
      // and the orders carried customers' names, phones and addresses.
      const squadBeautifulLog = mySquad ? { favoriteItemName, ordersCount: squadOrders.length, presentCount: squadPresence.length, savings: Number(mySquad.savings || mySquad.totalSavings || 0) } : null;
      // The leaderboard and the nearby radar are shown to every visitor, so they
      // carry only what those screens draw. The full record holds the owner's and
      // every member's phone and name, and the phone is the key to order tracking.
      const publicSquad = (sq: any) => ({
        id: sq.id,
        name: sq.name,
        tier: sq.tier,
        tierData: sq.tierData,
        points: sq.points,
        totalPoints: sq.totalPoints,
        teamPoints: sq.teamPoints,
        totalOrders: sq.totalOrders,
        // The radar labels the owner's own diwaniya by comparing this phone.
        ...(cleanQPhone && cleanPhone(sq.phone || "") === cleanQPhone ? { phone: sq.phone } : {}),
      });
      const publicActiveSquads = activeSquadsWithCoords.map((sq: any) => ({
        ...publicSquad(sq),
        lat: sq.lat,
        lng: sq.lng,
        location: { lat: sq.lat, lng: sq.lng, geofenceDistance: sq.location?.geofenceDistance },
        geofenceDistance: sq.geofenceDistance,
        squadGeofenceDistance: sq.squadGeofenceDistance,
        diwaniyaGeofenceDistance: sq.diwaniyaGeofenceDistance,
        radarDistance: sq.radarDistance,
      }));
      const diwaniyaNotifications = cleanQPhone
        ? (Array.isArray(data.diwaniyaNotifications) ? data.diwaniyaNotifications : [])
            .filter((n: any) => cleanPhone(n.toPhone || "") === cleanQPhone)
            .sort((a: any, b: any) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime())
            .slice(0, 30)
        : [];
      const unreadDiwaniyaNotifications = diwaniyaNotifications.filter((n: any) => !n.readAt).length;

      return await sendCompressedReadOnlyJson(req, res, {
         topSquads: topSquads.map(publicSquad),
         mySquad,
         myRank,
         myMemberData,
         userSquads,
         activeSquads: publicActiveSquads,
         pendingGeofenceRequests,
         myGeofenceRequests,
         squadPresence,
         activeGroupOrder,
         tempCodes,
         usualOrder,
         squadBeautifulLog,
         activeQatyaOrders,
         diwaniyaNotifications,
         unreadDiwaniyaNotifications
      });
    } catch(e) {
      res.status(500).json({ error: String(e) });
    }
  });

  app.post("/api/diwaniya-notifications/read", async (req, res) => {
    const { phone, notificationId, all } = req.body || {};
    if (!phone) return res.status(400).json({ error: "Missing phone" });
    const cleanTarget = cleanPhone(phone);
    const now = new Date().toISOString();
    const ok = await updateAppDataAtomically((current: any) => {
      const notifications = Array.isArray(current.diwaniyaNotifications) ? [...current.diwaniyaNotifications] : [];
      const updated = notifications.filter((n: any) => {
        const belongs = cleanPhone(n.toPhone || "") === cleanTarget;
        const matchesId = notificationId ? String(n.id) === String(notificationId) : true;
        return !(belongs && (all || matchesId));
      });
      return { diwaniyaNotifications: updated };
    });
    if (!ok) return res.status(500).json({ error: "Failed to mark notifications" });
    res.json({ success: true });
  });

  app.post("/api/squad-set-location", async (req, res) => {
    const { squadId, phone, lat, lng, geofenceDistance } = req.body;
    if (!squadId || lat === undefined || lng === undefined) {
      return res.status(400).json({ error: "Missing squadId, lat, or lng" });
    }
    const parsedLat = Number(lat);
    const parsedLng = Number(lng);
    if (!Number.isFinite(parsedLat) || !Number.isFinite(parsedLng) || Math.abs(parsedLat) > 90 || Math.abs(parsedLng) > 180) {
      return res.status(400).json({ error: "Invalid location coordinates" });
    }
    try {
      let savedDistance = Number.isFinite(Number(geofenceDistance)) ? Number(geofenceDistance) : 100;
      const ok = await updateAppDataAtomically((current: any) => {
        const squads = Array.isArray(current.squads) ? [...current.squads] : [];
        const idx = squads.findIndex((s: any) => String(s.id) === String(squadId));
        if (idx > -1) {
          const settings = current.settings || current.appSettings || current.config || {};
          const maxDistanceCandidates = [
            settings?.maxSquadGeofenceDistance,
            settings?.maxDiwaniyaGeofenceDistance,
            settings?.squadGeofenceDistance,
            settings?.diwaniyaGeofenceDistance,
            settings?.geofenceDistance,
            settings?.radarDistance,
            settings?.radarGeofenceDistance,
            settings?.squadSettings?.maxGeofenceDistance,
            settings?.squadSettings?.geofenceDistance,
            settings?.settings?.maxSquadGeofenceDistance,
            settings?.settings?.maxDiwaniyaGeofenceDistance,
            settings?.settings?.squadGeofenceDistance,
            settings?.settings?.diwaniyaGeofenceDistance,
            settings?.settings?.geofenceDistance,
            settings?.settings?.radarDistance,
            settings?.settings?.radarGeofenceDistance,
          ];
          const numericMaxDistances = maxDistanceCandidates.map((v: any) => Number(v)).filter((n: number) => Number.isFinite(n) && n > 0);
          const maxAllowedDistance = Math.max(10, Math.round(numericMaxDistances.length ? Math.max(...numericMaxDistances) : 100));
          const fallbackDistance = Number(squads[idx]?.geofenceDistance ?? squads[idx]?.location?.geofenceDistance ?? 100);
          const requestedDistance = Number(geofenceDistance ?? fallbackDistance);
          const normalizedDistance = Math.max(10, Math.min(maxAllowedDistance, Math.round(Number.isFinite(requestedDistance) && requestedDistance > 0 ? requestedDistance : fallbackDistance || 100)));
          savedDistance = normalizedDistance;
          squads[idx] = {
            ...squads[idx],
            lat: parsedLat,
            lng: parsedLng,
            geofenceDistance: normalizedDistance,
            location: {
              ...toPlainObject(squads[idx]?.location),
              lat: parsedLat,
              lng: parsedLng,
              geofenceDistance: normalizedDistance,
            },
          };
        }
        return { squads };
      }, ["squads"]);
      if (!ok) throw new Error("Failed to set squad location in database");
      res.json({ success: true, lat: parsedLat, lng: parsedLng, geofenceDistance: savedDistance });
    } catch(e) {
      res.status(500).json({ error: String(e) });
    }
  });

  app.post("/api/squad-geofence-join-request", async (req, res) => {
    const { name, phone, squadId, distance } = req.body;
    if (!phone || !squadId) {
      return res.status(400).json({ error: "Missing phone or squadId" });
    }
    const cleanQPhone = cleanPhone(phone);
    if (cleanQPhone.length !== 8) return res.status(400).json({ error: "Invalid phone" });
    const cleanName = String(name || "").trim();
    const safeDistance = Number.isFinite(Number(distance)) ? Number(distance) : 0;
    try {
      let isAutoApproved = false;
      let squadOwnerPhone = "";
      let squadNameForPush = "";
      
      const ok = await updateAppDataAtomically((current: any) => {
        const reqs = Array.isArray(current.geofenceJoinRequests) ? [...current.geofenceJoinRequests] : [];
        const squads = Array.isArray(current.squads) ? [...current.squads] : [];
        const squadIdx = squads.findIndex((s: any) => String(s.id) === String(squadId));
        if (squadIdx === -1) return null;
        
        const squad = { ...squads[squadIdx] };
        squad.membersList = toMembersArray(squad.membersList);
        const ownerPhone = cleanPhone(squad.phone || "");
        squadOwnerPhone = ownerPhone;
        squadNameForPush = String(squad.name || "");
        const isOwner = ownerPhone === cleanQPhone;
        const isMember = squad.membersList.some((m: any) => cleanPhone(m.phone) === cleanQPhone);
        
        // Remove existing pending/rejected from same user for same squad to overwrite nicely
        const filtered = reqs.filter((r: any) => !(cleanPhone(r.phone) === cleanQPhone && String(r.squadId) === String(squadId)));
        
        if (isOwner || isMember) {
          isAutoApproved = true;
          // Add as member if owner and not yet in membersList
          if (isOwner && !isMember) {
            squad.membersList.push({
              phone: cleanQPhone,
              name: cleanName || "المعزب",
              points: 0,
              joinedAt: new Date().toISOString()
            });
            squad.members = squad.membersList.length;
            squads[squadIdx] = squad;
          }
          
          filtered.push({
            phone: cleanQPhone,
            name: cleanName || (isOwner ? "المعزب" : "عضو قريب"),
            squadId: String(squadId),
            distance: safeDistance,
            timestamp: new Date().toISOString(),
            status: "approved"
          });
          
          const diwaniyaNotifications = pushDiwaniyaNotification(current.diwaniyaNotifications || [], {
            type: "join_approved",
            squadId,
            squadName: squad?.name || "",
            toPhone: cleanQPhone,
            fromPhone: ownerPhone,
            fromName: "الديوانية",
            title: "تم تفريش السجادة 🎉",
            message: isOwner ? "تم تفعيل موقعك الافتراضي ونزولك على سجادة ديوانيتك يا معزب!" : "أهلاً بك مجدداً في ديوانيتك! تم رصد وجودك ودخولك تلقائياً.",
            meta: { distance: safeDistance }
          });
          
          return { geofenceJoinRequests: filtered, squads, diwaniyaNotifications };
        } else {
          filtered.push({
            phone: cleanQPhone,
            name: cleanName || "عضو قريب",
            squadId: String(squadId),
            distance: safeDistance,
            timestamp: new Date().toISOString(),
            status: "pending"
          });
          
          const diwaniyaNotifications = pushDiwaniyaNotification(current.diwaniyaNotifications || [], {
            type: "join_request",
            squadId,
            squadName: squad?.name || "",
            toPhone: ownerPhone,
            fromPhone: cleanQPhone,
            fromName: cleanName || "عضو قريب",
            title: "واحد قريب من ديوانيتكم",
            message: `${cleanName || "أحد الربع"} ناطر موافقة المعزب.`,
            meta: { distance: safeDistance }
          });
          
          return { geofenceJoinRequests: filtered, diwaniyaNotifications };
        }
      }, ["squads"]);
      if (!ok) throw new Error("Failed to save geofence request");
      
      if (!isAutoApproved && squadOwnerPhone) {
        void sendDiwaniyaExternalPush({
          toPhones: [squadOwnerPhone],
          type: "join_request",
          ...diwaniyaPushText("join_request"),
          squadId: String(squadId),
          detail: { name: cleanName, squad: squadNameForPush },
          url: "/?showSquads=true"
        });
      }
      res.json({ success: true, autoApproved: isAutoApproved });
    } catch(e) {
      res.status(500).json({ error: String(e) });
    }
  });

  app.post("/api/squad-geofence-approve-request", async (req, res) => {
    const { phone, squadId, approved } = req.body;
    if (!phone || !squadId) return res.status(400).json({ error: "Missing phone or squadId" });
    try {
      const cleanTargetPhone = cleanPhone(phone);
      if (cleanTargetPhone.length !== 8) return res.status(400).json({ error: "Invalid phone" });
      let joinedSquad: any = null;
      const ok = await updateAppDataAtomically((current: any) => {
        const squads = Array.isArray(current.squads) ? [...current.squads] : [];
        const customers = Array.isArray(current.customers) ? [...current.customers] : [];
        const reqs = Array.isArray(current.geofenceJoinRequests) ? [...current.geofenceJoinRequests] : [];

        // Find and update status
        const rIdx = reqs.findIndex((r: any) => cleanPhone(r.phone) === cleanTargetPhone && String(r.squadId) === String(squadId));
        const requestObj = rIdx > -1 ? reqs[rIdx] : null;
        if (rIdx > -1) {
          reqs[rIdx] = { ...reqs[rIdx], status: approved ? "approved" : "rejected" };
        }

        if (approved) {
          let fIndex = squads.findIndex((s: any) => String(s.id) === String(squadId));
          if (fIndex > -1) {
            const squad = { ...squads[fIndex] };
            squad.membersList = toMembersArray(squad.membersList);
            const mIndex = squad.membersList.findIndex((m: any) => cleanPhone(m.phone) === cleanTargetPhone);
            if (mIndex === -1) {
              squad.membersList.push({
                phone: cleanTargetPhone,
                name: (requestObj ? requestObj.name : "") || "عضو قريب",
                points: 0,
                joinedAt: new Date().toISOString()
              });
            }
            squad.members = squad.membersList.length;
            squads[fIndex] = squad;
            joinedSquad = squad;

            // Update customer membership info
            const membership = { id: squad.id, squadId: squad.id, name: squad.name, joinedAt: new Date().toISOString() };
            const cidx = customers.findIndex((c: any) => cleanPhone(c.phone) === cleanTargetPhone);
            if (cidx > -1) {
              const ids = new Set([...toArray(customers[cidx].squadIds), customers[cidx].squadId].filter(Boolean).map(String));
              ids.add(String(squad.id));
              customers[cidx] = {
                ...customers[cidx],
                name: (requestObj ? requestObj.name : "") || customers[cidx].name,
                squadId: squad.id,
                squadIds: [...ids],
                diwaniyaName: squad.name,
                diwaniyaMemberships: [...toMembersArray(customers[cidx].diwaniyaMemberships).filter((m: any) => String(m.squadId || m.id) !== String(squad.id)), membership]
              };
            } else {
              customers.push({
                id: "CUST-" + Date.now().toString(36),
                name: (requestObj ? requestObj.name : "") || "",
                phone: cleanTargetPhone,
                address: "",
                lastOrderDate: new Date().toISOString(),
                squadId: squad.id,
                squadIds: [String(squad.id)],
                diwaniyaName: squad.name,
                diwaniyaMemberships: [membership],
                loyaltyPoints: 0,
                points: 0
              });
            }
          }
        }

        const notifyTitle = approved ? "المعزب قبلك" : "طلبك ما تم";
        const notifyMessage = approved
          ? `دش ديوانية ${joinedSquad?.name || "ربعك"}، حياك.`
          : `المعزب ما قبل طلب دخول ديوانية ${requestObj?.squadName || "الربع"} الحين.`;
        const diwaniyaNotifications = pushDiwaniyaNotification(current.diwaniyaNotifications || [], {
          type: approved ? "join_approved" : "join_rejected",
          squadId,
          squadName: joinedSquad?.name || requestObj?.squadName || "",
          toPhone: cleanTargetPhone,
          fromPhone: joinedSquad?.phone || "",
          fromName: "المعزب",
          title: notifyTitle,
          message: notifyMessage
        });

        return { geofenceJoinRequests: reqs, squads, customers, diwaniyaNotifications };
      }, ["squads", "customers"]);
      if (!ok) throw new Error("Failed atomic transaction");
      res.json({ success: true, squad: joinedSquad });
    } catch(e) {
      res.status(500).json({ error: String(e) });
    }
  });



  app.post("/api/squad-presence", async (req, res) => {
    const { squadId, phone, name, action, message } = req.body || {};
    if (!squadId || !phone || !action) return res.status(400).json({ error: "Missing squadId, phone, or action" });
    const normalizedAction = String(action || "").toLowerCase();
    if (!["in", "out", "wobble"].includes(normalizedAction)) return res.status(400).json({ error: "Invalid presence action" });
    const cleanTarget = cleanPhone(phone);
    if (cleanTarget.length !== 8) return res.status(400).json({ error: "Invalid phone" });
    const now = new Date().toISOString();
    let presence: any[] = [];
    const ok = await updateAppDataAtomically((current: any) => {
      const all = Array.isArray(current.squadPresence) ? [...current.squadPresence] : [];
      const squads = Array.isArray(current.squads) ? current.squads : [];
      const squad = squads.find((s: any) => String(s.id) === String(squadId));
      const filtered = all.filter((p: any) => !(String(p.squadId) === String(squadId) && cleanPhone(p.phone) === cleanTarget));
      if (normalizedAction === "in") {
        filtered.push({ squadId: String(squadId), phone: cleanTarget, name: name || "عضو", checkedInAt: now, lastSeenAt: now, isAuto: !!req.body.isAuto });
      } else if (normalizedAction === "wobble") {
        const existing = all.find((p: any) => String(p.squadId) === String(squadId) && cleanPhone(p.phone) === cleanTarget);
        if (existing) {
          filtered.push({
            ...existing,
            lastSeenAt: now,
            wobbleAt: now,
            wobbleMsg: message || "يا هلا بالربع! ☕"
          });
        } else {
          filtered.push({
            squadId: String(squadId),
            phone: cleanTarget,
            name: name || "عضو",
            checkedInAt: now,
            lastSeenAt: now,
            wobbleAt: now,
            wobbleMsg: message || "يا هلا بالربع! ☕"
          });
        }
      }
      presence = filtered.filter((p: any) => String(p.squadId) === String(squadId));
      const recipients = Array.from(new Set([
        squad?.phone,
        ...toMembersArray(squad?.membersList).map((m: any) => m.phone)
      ].map(cleanPhone).filter((ph: any) => ph && ph !== cleanTarget))) as string[];
      let diwaniyaNotifications = current.diwaniyaNotifications || [];
      if (normalizedAction === "in") {
        diwaniyaNotifications = pushDiwaniyaNotifications(diwaniyaNotifications, recipients.map((toPhone: string) => ({
            type: "presence_in",
            squadId,
            squadName: squad?.name || "",
            toPhone,
            fromPhone: phone,
            fromName: name || "عضو",
            title: "واحد من الربع وصل",
            message: `${name || "أحد الربع"} موجود بديوانية ${squad?.name || "الربع"}.`
        })));
      } else if (normalizedAction === "wobble") {
        diwaniyaNotifications = pushDiwaniyaNotifications(diwaniyaNotifications, recipients.map((toPhone: string) => ({
            type: "wobble_alert",
            squadId,
            squadName: squad?.name || "",
            toPhone,
            fromPhone: phone,
            fromName: name || "عضو",
            title: `تنبيه ديوانية ${squad?.name || "الربع"}`,
            message: message || `${name || "أحد الربع"} ينادي الربع.`
        })));
      }
      return { squadPresence: filtered, diwaniyaNotifications };
    }, ["squads"]);
    if (!ok) return res.status(500).json({ error: "Failed to update presence" });
    if (normalizedAction === "in" || normalizedAction === "wobble") {
      try {
        const current = await getAppDataForKeys(["squads"]);
        const squad = (Array.isArray(current.squads) ? current.squads : []).find((s: any) => String(s.id) === String(squadId));
        const recipients = Array.from(new Set([
          squad?.phone,
          ...toMembersArray(squad?.membersList).map((m: any) => m.phone)
        ].map(cleanPhone).filter((ph: any) => ph && ph !== cleanTarget)));
        if (recipients.length) {
          if (normalizedAction === "in") {
            void sendDiwaniyaExternalPush({
              toPhones: recipients,
              type: "presence_in",
              ...diwaniyaPushText("presence_in"),
              squadId: String(squadId),
              detail: { name, squad: squad?.name },
              url: "/?showSquads=true"
            });
          } else if (normalizedAction === "wobble") {
            void sendDiwaniyaExternalPush({
              toPhones: recipients,
              type: "wobble_alert",
              ...diwaniyaPushText("wobble_alert"),
              squadId: String(squadId),
              url: "/?showSquads=true"
            });
          }
        }
      } catch {}
    }
    res.json({ success: true, presence });
  });

  app.post("/api/squad-temp-code", async (req, res) => {
    const { squadId, phone } = req.body || {};
    if (!squadId || !phone) return res.status(400).json({ error: "Missing squadId or phone" });
    const code = String(Math.floor(1000 + Math.random() * 9000));
    const expiresAt = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
    let entry: any = null;
    const ok = await updateAppDataAtomically((current: any) => {
      const squads = Array.isArray(current.squads) ? current.squads : [];
      const squad = squads.find((s: any) => String(s.id) === String(squadId));
      if (!squad || cleanPhone(squad.phone || "") !== cleanPhone(phone)) return null;
      const codes = Array.isArray(current.squadTempCodes) ? [...current.squadTempCodes] : [];
      const fresh = codes.filter((c: any) => !(String(c.squadId) === String(squadId) && cleanPhone(c.ownerPhone || "") === cleanPhone(phone)) && new Date(c.expiresAt || 0).getTime() > Date.now());
      entry = { squadId: String(squadId), code, ownerPhone: cleanPhone(phone), createdAt: new Date().toISOString(), expiresAt, usedBy: [] };
      fresh.push(entry);
      const diwaniyaNotifications = pushDiwaniyaNotification(current.diwaniyaNotifications || [], {
        type: "temp_code",
        squadId,
        squadName: squad?.name || "",
        toPhone: phone,
        fromPhone: phone,
        fromName: "المعزب",
        title: "كود الدخول جاهز",
        message: `كود ديوانية ${squad?.name || "ربعك"}: ${code}`,
        meta: { code, expiresAt }
      });
      return { squadTempCodes: fresh, diwaniyaNotifications };
    });
    if (!ok || !entry) return res.status(403).json({ error: "Only squad owner can create code" });
    res.json({ success: true, code, expiresAt });
  });

  app.post("/api/squad-join-temp-code", tempCodeLimiter, async (req, res) => {
    const { code, phone, name } = req.body || {};
    if (!code || !phone) return res.status(400).json({ error: "Missing code or phone" });
    const cleanTarget = cleanPhone(phone);
    let joinedSquad: any = null;
    const ok = await updateAppDataAtomically((current: any) => {
      const codes = Array.isArray(current.squadTempCodes) ? [...current.squadTempCodes] : [];
      const cIdx = codes.findIndex((c: any) => String(c.code) === String(code) && new Date(c.expiresAt || 0).getTime() > Date.now());
      if (cIdx < 0) return null;
      const squadId = codes[cIdx].squadId;
      const squads = Array.isArray(current.squads) ? [...current.squads] : [];
      const sIdx = squads.findIndex((s: any) => String(s.id) === String(squadId));
      if (sIdx < 0) return null;
      const squad = { ...squads[sIdx], membersList: toMembersArray(squads[sIdx].membersList) };
      if (cleanPhone(squad.phone || codes[cIdx]?.ownerPhone || "") === cleanTarget) {
        return null;
      }
      if (!squad.membersList.some((m: any) => cleanPhone(m.phone) === cleanTarget)) {
        squad.membersList.push({ phone: cleanTarget, name: name || "عضو", points: 0, joinedAt: new Date().toISOString(), joinedByTempCode: String(code) });
      }
      squad.members = squad.membersList.length;
      squads[sIdx] = squad;
      joinedSquad = squad;
      codes[cIdx] = { ...codes[cIdx], usedBy: [...(codes[cIdx].usedBy || []), cleanTarget] };
      const customers = Array.isArray(current.customers) ? [...current.customers] : [];
      const cstIdx = customers.findIndex((c: any) => cleanPhone(c.phone) === cleanTarget);
      const membership = { id: squad.id, squadId: squad.id, name: squad.name, joinedAt: new Date().toISOString(), via: "tempCode" };
      if (cstIdx >= 0) {
        const ids = new Set([...toArray(customers[cstIdx].squadIds), customers[cstIdx].squadId].filter(Boolean).map(String));
        ids.add(String(squad.id));
        customers[cstIdx] = { ...customers[cstIdx], name: name || customers[cstIdx].name, squadId: squad.id, squadIds: [...ids], diwaniyaName: squad.name, diwaniyaMemberships: [...toMembersArray(customers[cstIdx].diwaniyaMemberships).filter((m:any)=>String(m.squadId||m.id)!==String(squad.id)), membership] };
      } else {
        customers.push({ id: "CUST-" + Date.now().toString(36), name: name || "", phone: cleanTarget, address: "", lastOrderDate: new Date().toISOString(), squadId: squad.id, squadIds: [String(squad.id)], diwaniyaName: squad.name, diwaniyaMemberships: [membership], loyaltyPoints: 0, points: 0 });
      }
      const diwaniyaNotifications = pushDiwaniyaNotifications(current.diwaniyaNotifications || [], [
        {
          type: "temp_code_joined",
          squadId: squad.id,
          squadName: squad.name,
          toPhone: squad.phone || codes[cIdx]?.ownerPhone || "",
          fromPhone: phone,
          fromName: name || "عضو",
          title: "عضو دش بالكود",
          message: `${name || "أحد الربع"} دش ديوانية ${squad.name}.`
        },
        {
          type: "temp_code_join_success",
          squadId: squad.id,
          squadName: squad.name,
          toPhone: phone,
          fromPhone: squad.phone || "",
          fromName: "المعزب",
          title: "دشيت الديوانية",
          message: `ارتبطت بديوانية ${squad.name}.`
        }
      ]);
      return { squadTempCodes: codes, squads, customers, diwaniyaNotifications };
    });
    if (!ok || !joinedSquad) return res.status(404).json({ error: "الكود غير صحيح أو انتهت صلاحيته، أو لا يمكن للمعزب استخدام كود ديوانيته." });
    res.json({ success: true, squad: joinedSquad });
  });

  app.post("/api/squad-group-order", async (req, res) => {
    const { squadId, phone, name, action, item, participants, title } = req.body || {};
    if (!squadId || !phone) return res.status(400).json({ error: "Missing squadId or phone" });
    let groupOrder: any = null;
    const ok = await updateAppDataAtomically((current: any) => {
      const groupOrders = Array.isArray(current.squadGroupOrders) ? [...current.squadGroupOrders] : [];
      const squads = Array.isArray(current.squads) ? current.squads : [];
      const squad = squads.find((s: any) => String(s.id) === String(squadId));
      let idx = groupOrders.findIndex((g: any) => String(g.squadId) === String(squadId) && g.status === "open");
      if (action === "close") {
        if (idx >= 0) groupOrders[idx] = { ...groupOrders[idx], status: "closed", closedAt: new Date().toISOString() };
        groupOrder = idx >= 0 ? groupOrders[idx] : null;
        const recipients = toMembersArray(squad?.membersList).map((m: any) => m.phone).filter((ph: any) => ph && cleanPhone(ph) !== cleanPhone(phone));
        const diwaniyaNotifications = pushDiwaniyaNotifications(current.diwaniyaNotifications || [], recipients.map((toPhone: string) => ({
          type: "group_order_closed",
          squadId,
          squadName: squad?.name || "",
          toPhone,
          fromPhone: phone,
          fromName: name || "عضو",
          title: "طلب الربع تسكر",
          message: `طلب ديوانية ${squad?.name || "الربع"} تسكر.`
        })));
        return { squadGroupOrders: groupOrders, diwaniyaNotifications };
      }
      if (idx < 0) {
        groupOrders.push({ id: "SGO-" + Date.now().toString(36), squadId: String(squadId), title: title || "طلب الربع", status: "open", createdAt: new Date().toISOString(), ownerPhone: cleanPhone(phone), ownerName: name || "المعزب", items: [], participants: [] });
        idx = groupOrders.length - 1;
      }
      const go = { ...groupOrders[idx], items: Array.isArray(groupOrders[idx].items) ? [...groupOrders[idx].items] : [], participants: Array.isArray(groupOrders[idx].participants) ? [...groupOrders[idx].participants] : [] };
      if (item) go.items.push({ ...item, addedByPhone: cleanPhone(phone), addedByName: name || "عضو", addedAt: new Date().toISOString() });
      if (Array.isArray(participants)) {
        const map = new Map(go.participants.map((p: any) => [cleanPhone(p.phone), p]));
        participants.forEach((p: any) => { if (p?.phone) map.set(cleanPhone(p.phone), { phone: cleanPhone(p.phone), name: p.name || "عضو" }); });
        go.participants = Array.from(map.values());
      }
      groupOrders[idx] = go;
      groupOrder = go;
      const isNewOpen = action === "open" && (!Array.isArray(current.squadGroupOrders) || !current.squadGroupOrders.some((g: any) => String(g.squadId) === String(squadId) && g.status === "open"));
      const recipients = isNewOpen ? toMembersArray(squad?.membersList).map((m: any) => m.phone).filter((ph: any) => ph && cleanPhone(ph) !== cleanPhone(phone)) : [];
      const diwaniyaNotifications = pushDiwaniyaNotifications(current.diwaniyaNotifications || [], recipients.map((toPhone: string) => ({
        type: "group_order_open",
        squadId,
        squadName: squad?.name || "",
        toPhone,
        fromPhone: phone,
        fromName: name || "عضو",
        title: "طلب الربع مفتوح",
        message: `${name || "أحد الربع"} فتح طلب ديوانية ${squad?.name || "الربع"}. قطيتكم جاهزة.`
      })));
      return { squadGroupOrders: groupOrders, diwaniyaNotifications };
    });
    if (!ok) return res.status(500).json({ error: "Failed to update group order" });
    res.json({ success: true, groupOrder });
  });

  app.post("/api/squad-add-memory", async (req, res) => {
    const { squadId, memory } = req.body;
    if (!squadId || !memory) return res.status(400).json({ error: "Missing squadId or memory" });
    try {
      const ok = await updateAppDataAtomically((current: any) => {
        const squads = Array.isArray(current.squads) ? [...current.squads] : [];
        const idx = squads.findIndex((s: any) => String(s.id) === String(squadId));
        if (idx > -1) {
          const s = { ...squads[idx] };
          s.memories = toArray(s.memories);
          s.memories.push(memory);
          squads[idx] = s;
        }
        return { squads };
      });
      if (!ok) throw new Error("Failed to save memory");
      res.json({ success: true });
    } catch (e) {
      res.status(500).json({ error: String(e) });
    }
  });

  app.post("/api/squad-delete-memory", async (req, res) => {
    const { squadId, memoryId } = req.body;
    if (!squadId || !memoryId) return res.status(400).json({ error: "Missing squadId or memoryId" });
    try {
      const ok = await updateAppDataAtomically((current: any) => {
        const squads = Array.isArray(current.squads) ? [...current.squads] : [];
        const idx = squads.findIndex((s: any) => String(s.id) === String(squadId));
        if (idx > -1) {
          const s = { ...squads[idx] };
          const memories = toArray(s.memories);
          s.memories = memories.filter((m: any) => String(m.id) !== String(memoryId));
          squads[idx] = s;
        }
        return { squads };
      });
      if (!ok) throw new Error("Failed to delete memory");
      res.json({ success: true });
    } catch (e) {
      res.status(500).json({ error: String(e) });
    }
  });

  app.post("/api/squad-create", async (req, res) => {
    const { name, phone, customerName } = req.body;
    if (!name) return res.status(400).json({ error: "Missing squad name" });
    try {
      let createdSquad: any = null;
      const ok = await updateAppDataAtomically((current: any) => {
        const squads = Array.isArray(current.squads) ? [...current.squads] : [];
        const customers = Array.isArray(current.customers) ? [...current.customers] : [];
        const newSquadId = squads.length > 0 ? Math.max(...squads.map((s:any)=>Number(s.id) || 0)) + 1 : 1;
        const cleanQPhone = cleanPhone(phone);
        createdSquad = {
           id: newSquadId,
           name: name,
           tier: "برونزية",
           points: 0,
           totalPoints: 0,
           teamPoints: 0,
           kingOrders: 0,
           members: phone ? 1 : 0,
           king: customerName || "عميل",
           phone: phone,
           membersList: phone ? [{ name: customerName || "عميل", phone: phone, points: 0, joinedAt: new Date().toISOString() }] : [],
           createdAt: new Date().toISOString()
        };
        squads.push(createdSquad);
        if (phone) {
           const cidx = customers.findIndex((c: any) => cleanPhone(c.phone) === cleanQPhone);
           const membership = { id: newSquadId, squadId: newSquadId, name, joinedAt: new Date().toISOString() };
           if (cidx > -1) {
              const ids = new Set([...toArray(customers[cidx].squadIds), customers[cidx].squadId].filter(Boolean).map(String));
              ids.add(String(newSquadId));
              customers[cidx] = { ...customers[cidx], name: customerName || customers[cidx].name, squadId: newSquadId, squadIds: [...ids], diwaniyaName: name, diwaniyaMemberships: [...toMembersArray(customers[cidx].diwaniyaMemberships).filter((m:any)=>String(m.squadId||m.id)!==String(newSquadId)), membership] };
           } else {
              customers.push({ id: "CUST-" + Date.now().toString(36), name: customerName || "", phone, address: "", lastOrderDate: new Date().toISOString(), squadId: newSquadId, squadIds: [String(newSquadId)], diwaniyaName: name, diwaniyaMemberships: [membership], loyaltyPoints: 0, points: 0 });
           }
        }
        return { squads, customers };
      });
      if (!ok) throw new Error("Failed to save squad");
      res.json({ success: true, squad: createdSquad });
    } catch(e) {
      res.status(500).json({ error: String(e) });
    }
  });

  app.post("/api/squad-join", async (req, res) => {
   const { phone, squadId, name } = req.body;
   if (!phone || !squadId) return res.status(400).json({ error: "Missing phone or squadId" });
   try {
     const cleanQPhone = cleanPhone(phone);
     if (cleanQPhone.length !== 8) return res.status(400).json({ error: "Invalid phone" });
     let joinedSquad: any = null;
     const ok = await updateAppDataAtomically((current: any) => {
       const squads = Array.isArray(current.squads) ? [...current.squads] : [];
       let finalSquadIndex = squads.findIndex((s:any) => String(s.id) === String(squadId));
       if (finalSquadIndex === -1) {
         return null;
       }
       const squad = { ...squads[finalSquadIndex] };
       squad.membersList = toMembersArray(squad.membersList);
       const ownerPhone = cleanPhone(squad.phone || "");
       const existingMemberIndex = squad.membersList.findIndex((m:any) => cleanPhone(m.phone) === cleanQPhone);
       if (ownerPhone && ownerPhone === cleanQPhone) {
         joinedSquad = squad;
         return { squads };
       }
       if (existingMemberIndex > -1) {
         joinedSquad = squad;
         return { squads };
       }


       const reqs = Array.isArray(current.geofenceJoinRequests) ? [...current.geofenceJoinRequests] : [];
       const filteredReqs = reqs.filter((r: any) => !(cleanPhone(r.phone) === cleanQPhone && String(r.squadId) === String(squadId) && String(r.status || "pending") === "pending"));
       filteredReqs.push({
         phone: cleanQPhone,
         name: name || "عميل",
         squadId: String(squadId),
         distance: null,
         timestamp: new Date().toISOString(),
         status: "pending",
         source: "manual_join"
       });
       const diwaniyaNotifications = pushDiwaniyaNotification(current.diwaniyaNotifications || [], {
         type: "join_request",
         squadId: squad.id,
         squadName: squad.name,
         toPhone: squad.phone || "",
         fromPhone: cleanQPhone,
         fromName: name || "عميل",
         title: "طلب دخول جديد",
         message: `${name || "أحد الربع"} ناطر موافقة المعزب لديوانية ${squad.name}.`,
         meta: { source: "manual_join" }
       });
       joinedSquad = { ...squad, joinRequestPending: true };
       return { squads, geofenceJoinRequests: filteredReqs, diwaniyaNotifications };
     });
     if (!ok) throw new Error("Failed to request squad join");
     const ownerPhone = cleanPhone(joinedSquad?.phone || "");
     if (joinedSquad?.joinRequestPending && ownerPhone) {
       void sendDiwaniyaExternalPush({
         toPhones: [ownerPhone],
         type: "join_request",
         ...diwaniyaPushText("join_request"),
         squadId: String(squadId),
         detail: { name, squad: joinedSquad?.name },
         url: "/?showSquads=true"
       });
     }
     res.json({ success: true, pendingApproval: Boolean(joinedSquad?.joinRequestPending), squad: joinedSquad });
   } catch(e) {
     res.status(500).json({ error: String(e) });
   }
  });

  app.get("/api/customers", async (req, res) => {
    let { phone } = req.query;
    if (!phone) {
      return res.status(400).json({ error: "Phone number required" });
    }
    try {
      const cleanQueryPhone = cleanPhone(phone);
      // A Kuwaiti number has 8 digits. Anything shorter (e.g. "?phone=x", which
      // cleans to "") would match every invoice/order saved without a phone and
      // hand out that person's name and address.
      if (cleanQueryPhone.length !== 8) return res.json([]);

      const d = await getAppDataRef();
      const data = d.data() || {};
      const customers = data.customers || [];
      const invoices = data.invoices || [];
      const orders = data.orders || [];

      const isPaid = (status?: string, paymentStatus?: string) => {
        const s = String(status || "").toLowerCase();
        const ps = String(paymentStatus || "").toLowerCase();
        return ps === 'paid' || s === 'paid' || s.includes('تم الدفع') || s.includes('تم التوصيل') || s === 'delivered' || s === 'completed' || s.includes('جاهز للتوصيل');
      };

      // Calculate loyalty points from paid active invoices only, matching the Admin customer source.
      const activeInvoices = invoices.filter((inv: any) => {
        const ph = cleanPhone(inv.customerPhone || inv.phone || "");
        return ph === cleanQueryPhone && isPaid(inv.status, inv.paymentStatus) && inv.deleted !== true && inv.isDeleted !== true;
      });
      const invoicesTotal = activeInvoices.reduce((sum: number, inv: any) => sum + (Number(inv.total || inv.totalAmount || inv.amount || 0)), 0);

      const computedPoints = Math.round(invoicesTotal);

      let matchedCustomers: any[] = [];
      customers.forEach((customer: any) => {
        const phoneField = customer.phone;
        if (phoneField && cleanPhone(phoneField) === cleanQueryPhone) {
          const stored = customer.loyaltyPoints !== undefined ? customer.loyaltyPoints : (customer.points || 0);
          matchedCustomers.push({
            ...customer,
            loyaltyPoints: computedPoints,
          });
        }
      });

      // If no customer profile found, try to synthesize one from their latest invoice
      if (matchedCustomers.length === 0) {
        // Reverse array to find the most recent one easily (since new ones are pushed to the end)
        const recentInvoice = [...invoices].reverse().find((inv: any) => {
          return cleanPhone(inv.customerPhone || inv.phone || "") === cleanQueryPhone;
        });
        
        if (recentInvoice) {
          matchedCustomers.push({
            name: recentInvoice.customerName || recentInvoice.name || "",
            phone: phone,
            address: recentInvoice.address || null,
            loyaltyPoints: computedPoints,
          });
        }
      }

      // If still nothing, try from orders
      if (matchedCustomers.length === 0) {
        const recentOrder = [...orders].reverse().find((o: any) => {
          return cleanPhone(o.customerPhone || o.phone || "") === cleanQueryPhone;
        });

        if (recentOrder) {
          matchedCustomers.push({
            name: recentOrder.customerName || recentOrder.name || "",
            phone: phone,
            address: recentOrder.address || null,
            loyaltyPoints: computedPoints,
          });
        }
      }

      return res.json(matchedCustomers);
    } catch (error) {
      console.error("Failed to fetch customers:", error);
      res.status(500).json({ error: "Failed to fetch customers" });
    }
  });

  // Helper function to process products uniformly
  const processProducts = (rawProducts: any[]) => {
    let products = (rawProducts || []).filter(
      (p: any) =>
        p.isActive !== false &&
        p.isHidden !== true &&
        p.hidden !== true &&
        p.visible !== false &&
        p.isVisible !== false,
    );

    const thirtyDaysAgo = Date.now() - 30 * 24 * 60 * 60 * 1000;

    products = products.map((p: any) => {
      let isNew = p.isNewProduct === true || p.isNew === true;
      if (!isNew && (p.createdAt || p.dateAdded || p.date)) {
        let timestamp = 0;
        if (p.createdAt && typeof p.createdAt === 'object' && p.createdAt.seconds) timestamp = p.createdAt.seconds * 1000;
        else if (p.createdAt) timestamp = new Date(p.createdAt).getTime();
        else if (p.dateAdded) timestamp = new Date(p.dateAdded).getTime();
        else if (p.date) timestamp = new Date(p.date).getTime();
        
        if (timestamp > thirtyDaysAgo) {
          isNew = true;
        }
      }
      return { ...p, isNewProduct: isNew };
    });

    return products;
  };


  const normalizeCustomerProductText = (value: any) =>
    String(value || "")
      .toLowerCase()
      .replace(/[إأآا]/g, "ا")
      .replace(/[ة]/g, "ه")
      .replace(/[ى]/g, "ي")
      .replace(/[ؤ]/g, "و")
      .replace(/[ئ]/g, "ي")
      .replace(/[ًٌٍَُِّْـ]/g, "")
      .trim();

  const getCustomerProductKey = (product: any) => {
    const name = normalizeCustomerProductText(product?.name || product?.productName || product?.nameAr || "");
    const category = normalizeCustomerProductText(product?.category || "");
    return `${category}::${name}`;
  };

  const isCustomerMenuFeatured = (product: any) =>
    product?.isMenuFeatured === true || product?.featuredInMenu === true;

  const getCustomerFeaturedRank = (product: any) => {
    const rank = Number(product?.featuredRank ?? product?.featuredOrder ?? product?.featuredPriority ?? 99);
    return Number.isFinite(rank) && rank > 0 ? rank : 99;
  };

  const mergeCustomerFeaturedState = (base: any, extra: any) => {
    if (!base || !extra) return base || extra;
    const baseFeatured = isCustomerMenuFeatured(base);
    const extraFeatured = isCustomerMenuFeatured(extra);
    if (!baseFeatured && !extraFeatured) return base;
    const bestRank = Math.min(getCustomerFeaturedRank(base), getCustomerFeaturedRank(extra));
    return {
      ...base,
      isMenuFeatured: baseFeatured || extraFeatured,
      featuredInMenu: base?.featuredInMenu === true || extra?.featuredInMenu === true,
      isFeatured: base?.isFeatured === true || extra?.isFeatured === true,
      featured: base?.featured === true || extra?.featured === true,
      featuredRank: Number.isFinite(bestRank) ? bestRank : 99,
    };
  };

  const preferCustomerDisplayProduct = (current: any, candidate: any) => {
    if (!current) return candidate;
    const currentHasImage = Boolean(current?.imageUrl || current?.image);
    const candidateHasImage = Boolean(candidate?.imageUrl || candidate?.image);
    let preferred = current;
    if (!currentHasImage && candidateHasImage) preferred = candidate;
    const currentActive = current?.isActive !== false && !current?.isOutOfStock;
    const candidateActive = candidate?.isActive !== false && !candidate?.isOutOfStock;
    if (!currentActive && candidateActive) preferred = candidate;
    return mergeCustomerFeaturedState(preferred, preferred === current ? candidate : current);
  };

  const getCustomerVisibleProducts = (products: any[] = []) => {
    const grouped = new Map<string, any>();
    (Array.isArray(products) ? products : []).forEach((product: any) => {
      const key = getCustomerProductKey(product);
      if (!key || key === "::") return;
      grouped.set(key, preferCustomerDisplayProduct(grouped.get(key), product));
    });
    return Array.from(grouped.values());
  };

  const buildCustomerTopProducts = (
    products: any[] = [],
    allInvoices: any[] = [],
  ) => {
    const productStats: Record<
      string,
      { count: number; revenue: number }
    > = {};
    allInvoices.forEach((order: any) => {
      if (!Array.isArray(order?.items)) return;
      order.items.forEach((item: any) => {
        if (!item?.productId) return;
        if (!productStats[item.productId]) {
          productStats[item.productId] = { count: 0, revenue: 0 };
        }
        const quantity = Number(item.quantity) || 1;
        const price = Number(item.priceAtTime || item.price || 0);
        productStats[item.productId].count += quantity;
        productStats[item.productId].revenue += price * quantity;
      });
    });

    const byQuantity = [...products]
      .filter((product) => (productStats[product.id]?.count || 0) > 0)
      .sort(
        (a, b) =>
          (productStats[b.id]?.count || 0) -
          (productStats[a.id]?.count || 0),
      )
      .slice(0, 15);
    const byRevenue = [...products]
      .filter((product) => (productStats[product.id]?.revenue || 0) > 0)
      .sort(
        (a, b) =>
          (productStats[b.id]?.revenue || 0) -
          (productStats[a.id]?.revenue || 0),
      )
      .slice(0, 15);

    const mixedMap = new Map<string, any>();
    byQuantity.forEach((product) => mixedMap.set(product.id, product));
    byRevenue.forEach((product) => mixedMap.set(product.id, product));
    const allTopProducts = Array.from(mixedMap.values());
    if (allTopProducts.length < 6) {
      const fallbacks = [...products]
        .filter((product) => !product.isHidden && !product.isOutOfStock)
        .slice(0, 20);
      fallbacks.forEach((product) => {
        if (!mixedMap.has(product.id)) {
          allTopProducts.push(product);
          mixedMap.set(product.id, product);
        }
      });
    }

    return allTopProducts.sort(() => 0.5 - Math.random()).slice(0, 6);
  };

  // One read-only request replaces the two large, overlapping product requests.
  // Top products are represented by IDs because their full objects already exist
  // in the menu array. Inline images are de-duplicated only for network transport.
  app.get("/api/customer-menu", async (req, res) => {
    try {
      const data = await getDisplayData([
        "products",
        "supplierCopies",
        "invoices",
      ]);
      const allProducts = [
        ...(data.products || []),
        ...(data.supplierCopies || []),
      ];
      const products = getCustomerVisibleProducts(
        processProducts(allProducts),
      ).sort((a: any, b: any) =>
        (a.name || "").localeCompare(b.name || "", "ar"),
      );
      const topProducts = buildCustomerTopProducts(
        products,
        data.invoices || [],
      );
      const packedMenu = packCustomerMenuProducts(products);

      return await sendCompressedCustomerMenuJson(req, res, {
        success: true,
        formatVersion: 1,
        products: packedMenu.products,
        topProductIds: topProducts
          .map((product: any) => String(product?.id || ""))
          .filter(Boolean),
        assetPack: packedMenu.assetPack,
        transportStats: packedMenu.stats,
      });
    } catch (error) {
      console.error("[CUSTOMER_MENU] Failed:", error);
      return res.status(500).json({ error: "Failed to fetch customer menu" });
    }
  });

  // 5. Top Products
  app.get("/api/top-products", async (req, res) => {
    try {
      const data = await getDisplayData(["products", "supplierCopies", "invoices"]);
      const allProducts = [...(data.products || []), ...(data.supplierCopies || [])];
      const products = getCustomerVisibleProducts(processProducts(allProducts));
      return await sendCompressedReadOnlyJson(req, res, buildCustomerTopProducts(products, data.invoices || []));
    } catch (error) {
      res.status(500).json({ error: "Failed to fetch top products" });
    }
  });

  // 6. Products
  app.get("/api/recent-fomo", async (req, res) => {
    try {
      // First, get all active products from the shared database
      const fomoData = await getDisplayData(["products", "orders", "invoices"]);
      const activeProducts =
        fomoData.products?.filter((p: any) => !p.isHidden) ||
        [];
      const activeProductNames = new Set(
        activeProducts.map((p: any) => p.name),
      );

      // Get the most recent 150 orders to find valid recent purchases
      const allOrders = fomoData.orders || [];
      const allInvoices = fomoData.invoices || [];
      const combinedOrders = [...allOrders, ...allInvoices].sort((a: any, b: any) => {
        const dateA = new Date(a.createdAt || a.date || 0).getTime();
        const dateB = new Date(b.createdAt || b.date || 0).getTime();
        return dateB - dateA;
      }).slice(0, 150);

      const recentOrders: any[] = [];
      const seenNames = new Set<string>();

      combinedOrders.forEach((data: any) => {
        if (
          data.customerName &&
          data.address &&
          typeof data.address === "object" &&
          data.address.region &&
          data.address.region !== "غير محدد"
        ) {
          // Only include realistic ones
          if (
            (data.status === "paid" ||
              data.status === "تم الدفع" ||
              data.status === "pending" ||
              data.status === "قيد الانتظار" ||
              data.status === "تم الدفع بنجاح") &&
            recentOrders.length < 50
          ) {
            const items = data.items || [];
            // STRICT: Only use items that EXACTLY match real products in the shared database
            const validItems = items.filter(
              (i: any) => i && i.name && activeProductNames.has(i.name),
            );
            const randomItem =
              validItems.length > 0
                ? validItems[Math.floor(Math.random() * validItems.length)]
                : null;

            if (randomItem) {
              let fNameParts = String(data.customerName).trim().split(" ");
              let fName = fNameParts[0] || "عميل";
              if (
                (fName === "ام" ||
                  fName === "أم" ||
                  fName === "ابو" ||
                  fName === "أبو" ||
                  fName === "بو") &&
                fNameParts.length > 1
              ) {
                fName = fName + " " + fNameParts[1];
              }

              if (!seenNames.has(fName)) {
                seenNames.add(fName);
                // STRICT: Use real area and real time from the order itself
                const area = data.address.region;

                let timestamp = data.createdAt;
                if (timestamp?.toDate) timestamp = timestamp.toDate();
                else if (typeof timestamp === "number")
                  timestamp = new Date(timestamp);
                else if (typeof timestamp === "string")
                  timestamp = new Date(timestamp);
                else timestamp = new Date(); // fallback if missing

                recentOrders.push({
                  name: fName,
                  area: area,
                  time: timestamp.toISOString(),
                  productName: randomItem.name,
                });
              }
            }
          }
        }
      });

      // We do NOT pad with fake orders anymore. Only real data from the database.

      // Shuffle the final list to keep it feeling fresh without altering real data
      const shuffled = recentOrders.sort(() => 0.5 - Math.random());
      res.json(shuffled);
    } catch (e) {
      console.error("Failed to get recent FOMO:", e);
      res.status(500).json([]);
    }
  });

  app.get("/api/products", async (req, res) => {
    try {
      const data = await getDisplayData(["products", "supplierCopies"]);
      const allProducts = [...(data.products || []), ...(data.supplierCopies || [])];
      let products = getCustomerVisibleProducts(processProducts(allProducts));

      // Sort alphabetically
      products.sort((a: any, b: any) =>
        (a.name || "").localeCompare(b.name || "", "ar"),
      );

      return await sendCompressedReadOnlyJson(req, res, products);
    } catch (error) {
      console.error("DEBUG: Failed to fetch products in /api/products:", error);
      res.status(500).json({
        error: "Failed to fetch products",
        details: error instanceof Error ? error.message : String(error),
      });
    }
  });

  app.post("/api/smart-search", async (req, res) => {
    try {
      const { query: searchQuery } = req.body;
      if (!searchQuery || !String(searchQuery).trim()) {
        return res.json({ matchingIds: [], message: "" });
      }

      // Fetch active menu products
      const data = await getAppDataForKeys(["products", "supplierCopies"]);
      const allProducts = [...(data.products || []), ...(data.supplierCopies || [])];
      const products = getCustomerVisibleProducts(processProducts(allProducts));

      // Simplify product catalog for Gemini to keep token counts small and focused
      const catalog = products.map((p: any) => ({
        id: p.id || p.productId,
        name: p.name,
        nameEn: p.nameEn,
        category: p.category,
        price: p.price,
        description: p.preparationInstructions || ""
      }));

      const systemInstruction = `أنت المساعد الذكي جداً والمستشار الغذائي الخبير في مطبخ التراث الكويتي.
مهمتك هي تحليل استعلام البحث الذي يكتبه المستخدم باللغة العربية بلهجات متعددة (خاصة اللهجة الكويتية والخليجية العامية والفصحى) بدقة فائقة وفهمه واختيار وتلمس الوجبات والمنتجات المناسبة له من قائمة طعامنا، وكتابة تلميح أو تعليق كويتي دافئ وحبّي وحنون جداً يخاطب العميل بشكل شخصي ومباشر بقمة العاطفة والذكاء الكويتي الأصيل.

تعليمات هامة:
1. العميل قد يبحث عن:
- حميات أو قيود صحية: مثلاً (بدون عيش، كيتو، دايت، خفيف، بدون بصل، نباتي، بروتين عالي).
- حالات مزاجية أو صحية: مثلاً (مريض، منشول، مصخن، تعبان، يوعان يوع مو طبيعي، مشتهر، ولهان على طبخ أمي).
- مناسبات وتجمعات: مثلاً (ديوانية، يمعه ربع، عشاء عائلي، زوارة، صواني كبار).
- أوقات خاصة: مثلاً (سهران، جوع آخر الليل، ريوق خفيف، تحلية بعد الغدا).
- رغبة في نوع طعام محدد جداً حتى بمرادفاته الشعبية: مثلاً (عقيل، مجبوس، لحم ذبيحة، حلو، مرق، مرقة، شوربة، هيل، دارسين).

2. طريقة فهم الوجبات وصحّتها:
- إذا العميل طلب "بدون عيش": يجب استبعاد أي مجبوس أو برياني يحتوي عيش بشكل تلقائي أو اختيار الوجبات التي تتوفر كلحوم أو إيدامات أو يمكن تعديلها، أو شوربات وسلطات، أو صواني مشاوي.
- إذا العميل قال "مريض" أو "مصخن": الأولوية المطلقة للشوربات الدافئة (مثال شوربة لسان عصفور، شوربة خضار، شوربة عدس) والمرقات الخفيفة، والمشروبات الدافئة إن وجدت. واكتب له دعاء بالشفاء بلهجة كويتية رحيمة ("أجر وعافية يالغالي وما تشوف شر...").
- إذا العميل قال "سفر" أو "راجع من السفر": دلّه على الصواني السريعة والمشبعة الفورية التي تسد جوعه وجوع عائلته فوراً بعد وعثاء السفر.
- إذا العميل قال "حلو" أو "تحلية" أو "أبي شي بارد": رتّب له الحلويات المتوفرة لدينا مثل (قرص عقيلي، لقيمات، كيكة، حلوى، إلخ).

3. الرد الكويتي (message):
- يجب أن يكون رداً دافئاً جداً جالب للحنين، يفيض ترحيباً ("يا بعد قلبي"، "يا أخوي الغالي"، "يا أختي الغالية"، "من عيوني"، "يا بعد طوايف أهلي")، ومفصّلاً تماماً بناءً على الكلمات المفتاحية والحالة التي كتبها المستخدم.
- اشرح له بذكاء شديد لماذا اخترت له هذه الوجبات بالذات (مثال: "بما أنك مسوي دايت وتبيه بدون عيش، اخترت لك هالمشاوي اللذيذة والشوربة الخفيفة اللي تترس بطنك بدون ما تخرب رجيمك...").

4. أرجع النتيجة في صيغة JSON مطابقة تماماً للمواصفات التالية:
{
  "matchingIds": ["id1", "id2", ...], // مصفوفة تحتوي على معرفات المنتجات المطابقة مرتبة حسب الأولوية القصوى للمطابقة (الأكثر شبهاً وملاءمةً بالأعلى).
  "message": "نص الرسالة الكويتية الدافئة والذكية جداً هنا"
}`;

      const userContent = `استعلام البحث للعميل: "${searchQuery}"\n\nكتالوج المنتجات المتاح لدينا:\n${JSON.stringify(catalog, null, 2)}`;

      // Routed through the AI Gateway: valid model id + per-IP/global cost caps
      // + shared retry/timeout. (Previously called an invalid "gemini-3.5-flash".)
      const parsed = await generateStructured<{ matchingIds?: string[]; message?: string }>({
        clientIp: clientIpOf(req),
        model: "fast",
        systemInstruction,
        contents: userContent,
        maxOutputTokens: 1024,
        schema: {
          type: Type.OBJECT,
          properties: {
            matchingIds: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: "List of matching product IDs sorted by relevance"
            },
            message: {
              type: Type.STRING,
              description: "A friendly, warm, highly personalized Kuwaiti explanation matching the user's query"
            }
          },
          required: ["matchingIds", "message"]
        }
      });

      res.json({
        matchingIds: Array.isArray(parsed?.matchingIds) ? parsed.matchingIds : [],
        message: parsed?.message || "أبشر! جرب هالوجبات الطيبة لطلبك."
      });
    } catch (error) {
      console.error("[SMART_SEARCH_ERROR]:", error);
      res.status(500).json({ matchingIds: [], message: "حصل التباس بسيط بالسرش الذكي الذكاء الاصطناعي موجه!" });
    }
  });

  // Shared: build the customer-visible menu catalog for AI features.
  async function loadAiCatalog() {
    const data = await getAppDataForKeys(["products", "supplierCopies"]);
    const allProducts = [...(data.products || []), ...(data.supplierCopies || [])];
    const products = getCustomerVisibleProducts(processProducts(allProducts));
    return toCatalog(products);
  }

  // "اطلب لي" — Function-Calling cart builder. Returns a SUGGESTION only;
  // the client must confirm before it touches the basket. Never mutates state.
  app.post("/api/ai/order-for-me", async (req, res) => {
    try {
      const { query, partySize, budget, preferences } = req.body || {};
      const catalog = await loadAiCatalog();
      if (!catalog.length) {
        return res.status(503).json({ error: "المنيو غير متاح حالياً" });
      }
      const suggestion = await suggestOrderForMe({
        clientIp: clientIpOf(req),
        catalog,
        query: query ? String(query).slice(0, 400) : undefined,
        partySize: Number(partySize) || undefined,
        budget: Number(budget) || undefined,
        preferences: preferences ? String(preferences).slice(0, 300) : undefined,
      });
      res.json(suggestion);
    } catch (error: any) {
      if (error instanceof AiBudgetError) {
        return res.status(429).json({ error: "الخدمة مزدحمة، جرب بعد لحظات" });
      }
      console.error("[AI_ORDER_FOR_ME_ERROR]:", error?.message || error);
      res.status(500).json({ error: "تعذّر بناء الاقتراح، حاول مرة ثانية" });
    }
  });

  // Order Support — grounded strictly on the customer's real orders.
  app.post("/api/ai/order-support", async (req, res) => {
    try {
      const { phone, orderId, question } = req.body || {};
      if (!question || !String(question).trim()) {
        return res.status(400).json({ error: "السؤال مطلوب" });
      }
      if (!phone && !orderId) {
        return res.status(400).json({ error: "رقم الهاتف أو رقم الطلب مطلوب" });
      }

      const d = await getAppDataRef();
      const appData = d.data() || {};
      const allOrders: any[] = appData.orders || [];

      let orders: any[] = [];
      if (orderId) {
        orders = allOrders.filter((o) => String(o?.id) === String(orderId));
      }
      if (!orders.length && phone) {
        const cleanQueryPhone = cleanPhone(String(phone));
        orders = allOrders.filter(
          (o) => cleanPhone(o.customerPhone || o.phone) === cleanQueryPhone,
        );
      }
      orders.sort(
        (a, b) =>
          new Date(b.createdAt || b.date || 0).getTime() -
          new Date(a.createdAt || a.date || 0).getTime(),
      );

      const result = await answerOrderSupport({
        clientIp: clientIpOf(req),
        question: String(question).slice(0, 400),
        orders,
      });
      res.json(result);
    } catch (error: any) {
      if (error instanceof AiBudgetError) {
        return res.status(429).json({ error: "الخدمة مزدحمة، جرب بعد لحظات" });
      }
      console.error("[AI_ORDER_SUPPORT_ERROR]:", error?.message || error);
      res.status(500).json({ error: "تعذّر الرد الآن، حاول مرة ثانية" });
    }
  });

  // Smart upsell — at most one non-intrusive complement. Returns null when
  // nothing suitable, so the UI can stay quiet.
  app.post("/api/ai/upsell", async (req, res) => {
    try {
      const { cartProductIds, cartCategories, subtotal } = req.body || {};
      const ids = Array.isArray(cartProductIds) ? cartProductIds.map(String) : [];
      if (!ids.length) return res.json({ suggestion: null });

      const catalog = await loadAiCatalog();
      const result = await suggestUpsell({
        clientIp: clientIpOf(req),
        catalog,
        cartProductIds: ids,
        cartCategories: Array.isArray(cartCategories) ? cartCategories.map(String) : [],
        subtotal: Number(subtotal) || 0,
      });
      res.json(result);
    } catch (error: any) {
      if (error instanceof AiBudgetError) {
        return res.json({ suggestion: null }); // upsell is optional — fail silent
      }
      console.error("[AI_UPSELL_ERROR]:", error?.message || error);
      res.json({ suggestion: null });
    }
  });

  // Lightweight AI usage/cost snapshot for ops visibility.
  app.get("/api/ai/usage", (_req, res) => {
    res.json(getAiUsageSnapshot());
  });


  // Function to generate a unified, completely unique ID
  function generateUnifiedId(prefix = "ORD") {
    const timestamp = Date.now();
    const randomSuffix = Math.random()
      .toString(36)
      .substring(2, 6)
      .toUpperCase();
    return `${prefix}-${timestamp}-${randomSuffix}`;
  }

  const ADMIN_PUSH_ORDER_CREATED_URL =
    process.env.ADMIN_PUSH_ORDER_CREATED_URL ||
    process.env.ADMIN_PUSH_ENDPOINT ||
    "https://alturath-admin-0200723670.web.app/api/push/order-created-alert";

  async function nudgeAdminOrderCreatedPush(order: any) {
    if (!order?.id) return;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);

    try {
      const response = await fetch(ADMIN_PUSH_ORDER_CREATED_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderId: order.id,
          orderNumber: order.orderNumber || order.invoiceNo || order.id,
          total: Number(order.total || order.totalAmount || 0),
          source: "order_server_create",
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        console.warn(`[PUSH_NUDGE] Admin push endpoint returned ${response.status}`);
      }
    } catch (error: any) {
      console.warn("[PUSH_NUDGE] Admin push nudge skipped:", error?.message || String(error));
    } finally {
      clearTimeout(timeout);
    }
  }

  function scheduleAdminOrderCreatedPush(order: any) {
    if (process.env.NODE_ENV !== "test") void nudgeAdminOrderCreatedPush(order);

    const pendingRetryMs = Math.max(
      30000,
      Math.min(10 * 60 * 1000, Number(process.env.ADMIN_PENDING_PUSH_RETRY_MS || 125000))
    );

    setTimeout(() => {
      if (process.env.NODE_ENV !== "test") void nudgeAdminOrderCreatedPush(order);
    }, pendingRetryMs);
  }

  // 7. Orders Submission
  const idempotencyCache = new Set();

  // صور المنتجات مخزّنة كـ data URL (~70KB لكل صورة)؛ لا نحفظها داخل الطلب
  // لأن كل الطلبات تعيش في مستند Firestore واحد. الصورة تُسترجع من المنتج عند العرض.
  const isDataUrl = (v: any) => typeof v === "string" && v.startsWith("data:");
  const stripHeavyItemFields = (item: any) => {
    if (!item || typeof item !== "object") return item;
    const clean: any = { ...item };
    if (isDataUrl(clean.image)) delete clean.image;
    if (clean.product && typeof clean.product === "object") {
      const { imageUrl, image, ...product } = clean.product;
      if (imageUrl && !isDataUrl(imageUrl)) product.imageUrl = imageUrl;
      if (image && !isDataUrl(image)) product.image = image;
      clean.product = product;
    }
    return clean;
  };

  app.post("/api/orders", async (req, res) => {
    if (process.env.NODE_ENV !== "test" && await rejectCheckoutWhenStoreClosed(res)) return;

    const idempotencyKey = req.headers['idempotency-key'] || req.headers['x-idempotency-key'];
    if (idempotencyKey) {
        if (idempotencyCache.has(idempotencyKey)) {
            return res.status(409).json({ error: "Duplicate order request detected." });
        }
        idempotencyCache.add(idempotencyKey);
        setTimeout(() => idempotencyCache.delete(idempotencyKey), 10 * 60 * 1000);
    }

    let {
      customerName,
      customerPhone,
      address,
      items,
      deliveryFee,
      total: _clientTotal,
      regionId,
      generalNotes,
      isFreeDelivery,
      deliveryType,
      status,
      paymentStatus,
      splitType,
      splitParticipants,
      splitPayments,
      squadId,
      squadName,
      squadTier,
      qatiaType,
      splitOrigin,
      deliverySlot,
    } = req.body;

    console.log(
      `[ORDER] New order request from ${customerPhone} (${customerName}) total: ${_clientTotal}`,
    );

    // Basic validation
    if (
      !customerName ||
      !customerPhone ||
      !address ||
      !items ||
      !Array.isArray(items) ||
      items.length === 0 ||
      typeof _clientTotal !== "number"
    ) {
      console.warn("[ORDER] Invalid order data received:", req.body);
      return res.status(400).json({ error: "بيانات الطلب غير مكتملة" });
    }

    const appDataRef = await getAppDataForKeys(['products', 'promocodes']);
    const dbProducts = appDataRef.products || [];

    const settingsRef = await getAppData();
    const dbSettings = settingsRef.settings || {};
    const dbZones = settingsRef.zones || [];

    const askedFor = readDeliverySlot(deliverySlot, getConfiguredStoreStatus(settingsRef));
    if (askedFor === "unavailable") {
      return res.status(400).json({ code: "DELIVERY_TIME", error: "وقت التوصيل اللي اخترته ما عاد متاح، اختار وقت ثاني." });
    }

    // Resolve delivery fee from server side zones or settings
    let trustedDeliveryFee = 0;
    if (!isFreeDelivery) {
       const zone = dbZones.find(z => String(z.id) === String(regionId));
       if (zone && zone.fee !== undefined) {
           trustedDeliveryFee = Number(zone.fee);
       } else if (dbSettings.deliveryFee !== undefined) {
           trustedDeliveryFee = Number(dbSettings.deliveryFee);
       } else {
           trustedDeliveryFee = Number(deliveryFee || 0); // Last resort if absolutely no server config
           // Actually, the reviewer asked NOT to trust client fallback. So let's default to 0 if not found, or reject.
           trustedDeliveryFee = 0; // Secure fallback
       }
    }

    let calculatedTotal = 0;

    for (const item of items) {
      // Cart items carry a random cart-line `id`; the catalog id is `productId`.
      const dbProduct =
        dbProducts.find((p) => item.productId != null && String(p.id) === String(item.productId)) ||
        dbProducts.find((p) => String(p.id) === String(item.id));
      if (!dbProduct) {
         return res.status(400).json({ error: "Product not found in catalog" });
      }

      // Add-ons and extras priced from the catalog; only the customer's choices come from the client.
      const trustedExtras: { name: string; price: number }[] = [];
      for (const extra of Array.isArray(item.selectedExtras) ? item.selectedExtras : []) {
        const dbExtra = normalizeAddons(dbProduct.extras).find((e: any) => e?.name === extra?.name);
        if (!dbExtra) return res.status(400).json({ error: "Invalid option selected" });
        trustedExtras.push({ name: dbExtra.name, price: Number(dbExtra.price || 0) });
      }
      const qty = Number(item.quantity) || 1;
      const lineWithAddons = calculateItemTotalWithAddons({
        ...item,
        addons: undefined,
        price: Number(dbProduct.price || 0),
        quantity: qty,
        selectedExtras: trustedExtras,
        product: dbProduct,
      });
      calculatedTotal += lineWithAddons - Number(dbProduct.price || 0) * qty;

      let itemTotal = Number(dbProduct.price || 0);
      if (Array.isArray(item.options)) {
         for (const clientOpt of item.options) {
             let foundOpt: any = null;
             if (Array.isArray(dbProduct.options)) {
                foundOpt = dbProduct.options.find(o => (o.name && o.name === clientOpt.name) || (o.id && o.id === clientOpt.id));
             }
             if (!foundOpt && Array.isArray(dbProduct.addons)) {
                foundOpt = dbProduct.addons.find(o => (o.name && o.name === clientOpt.name) || (o.id && o.id === clientOpt.id));
             }

             if (foundOpt) {
                itemTotal += Number(foundOpt.price || 0);
             } else {
                return res.status(400).json({ error: "Invalid option selected" });
             }
         }
      }
      calculatedTotal += itemTotal * (Number(item.quantity) || 1);
    }

    // Discounts: promo codes are re-validated here; the diwaniya tier discount
    // (max 15%) is computed client-side, so accept the client's figure up to that cap.
    const trustedItemsTotal = calculatedTotal;
    let trustedDiscount = 0;
    const promoCode = String(req.body.promoCode || "").trim().toUpperCase();
    const isReviewOrder = isReviewCouponCode(promoCode);
    if (isReviewOrder) {
      trustedDiscount = trustedItemsTotal + trustedDeliveryFee;
    } else if (promoCode) {
      const promo = (appDataRef.promocodes || []).find(
        (p: any) => String(p?.code || "").toUpperCase() === promoCode && p.isActive,
      );
      if (promo) {
        const value = Number(promo.value ?? promo.discountValue ?? 0);
        trustedDiscount = promo.type === "percentage" ? trustedItemsTotal * (value / 100) : value;
      }
    } else if (squadId) {
      const clientDiscount = trustedItemsTotal + trustedDeliveryFee - Number(_clientTotal);
      trustedDiscount = Math.min(Math.max(0, clientDiscount), trustedItemsTotal * 0.15);
    }

    calculatedTotal = Math.max(0, trustedItemsTotal + trustedDeliveryFee - trustedDiscount);
    const total = Number(calculatedTotal.toFixed(3));
    if (Math.abs(total - Number(_clientTotal)) > 0.001) {
      console.warn(`[ORDER] Client total ${_clientTotal} differs from server total ${total}`);
    }


    const orderCustomId = generateUnifiedId("ORD");

    const newOrder: any = {
      id: orderCustomId,
      linkedInvoiceId: orderCustomId,
      customerName: String(customerName).substring(0, 100),
      customerPhone: String(customerPhone).substring(0, 20),
      address: typeof address === "string" ? { full: address } : { ...address },
      items: items.map(stripHeavyItemFields),
      deliveryFee: deliveryFee || 0,
      isFreeDelivery: isFreeDelivery || false,
      deliveryType: deliveryType || (isFreeDelivery ? "free" : null),
      total,
      regionId: regionId || null,
      // Never trust paid-like state from the client at order creation.
      // Payment state only transitions to "paid" via the payment webhook /
      // admin endpoints. Clients may only choose from known unpaid statuses.
      status: (() => {
        const allowedClientStatuses = ["جديد", "بانتظار الدفع", "قيد تجميع القطية", "pending"];
        if (total < 0.001) return "تم الدفع بنجاح";
        return allowedClientStatuses.includes(String(status || "")) ? status : "جديد";
      })(),
      paymentStatus: (() => {
        const allowedClientPaymentStatuses = ["pending", "split"];
        if (total < 0.001) return "paid";
        return allowedClientPaymentStatuses.includes(String(paymentStatus || "")) ? paymentStatus : "pending";
      })(),
      createdAt: new Date().toISOString(),
      source: "customer_website",
      generalNotes: generalNotes || "",
      ...(askedFor || {}),
    };

    if (isReviewOrder) {
      // Clearly labelled test order from the App Store reviewer; no real payment.
      newOrder.isReviewOrder = true;
      newOrder.isTestOrder = true;
      newOrder.customerName = `[تجربة مراجعة آبل] ${newOrder.customerName}`.substring(0, 100);
      newOrder.generalNotes = `طلب تجريبي من مراجعة آبل - لا يُحضَّر ولا يُوصَّل. ${newOrder.generalNotes}`.trim();
    }

    const normalizedQatiaType = String(qatiaType || "").toLowerCase();
    const normalizedSplitOrigin = String(splitOrigin || "").toLowerCase();
    const isDiwaniyaQatya =
      Boolean(splitType) &&
      (
        normalizedQatiaType === "diwaniya" ||
        normalizedSplitOrigin.startsWith("diwaniya")
      );

    if (splitType) {
      newOrder.qatiaType = isDiwaniyaQatya ? "diwaniya" : "traditional";
      newOrder.splitOrigin = isDiwaniyaQatya ? (splitOrigin || "diwaniya_checkout") : (splitOrigin || "customer_traditional");
    }

    if (isDiwaniyaQatya) {
      newOrder.squadId = squadId || null;
      newOrder.squadName = squadName || null;
      newOrder.squadTier = squadTier || null;
    }

    const cleanSplitPhone = (value: any) => String(value || "").replace(/\D/g, "").slice(-8);
    const normalizeSplitMembers = (source: any) => {
      if (!Array.isArray(source)) return [];
      const map = new Map<string, any>();
      source.forEach((member: any) => {
        const phone = cleanSplitPhone(
          member?.phone ||
          member?.mobile ||
          member?.customerPhone ||
          member?.phoneNumber ||
          member?.tel ||
          member?.msisdn ||
          member?.whatsapp ||
          member?.contactPhone ||
          member?.number
        );
        if (!phone || phone.length < 8) return;
        const current = map.get(phone) || {};
        map.set(phone, {
          id: current.id || member?.id || `P-${phone}`,
          name: String(member?.name || member?.customerName || member?.displayName || member?.fullName || current.name || "عضو").trim() || "عضو",
          phone,
          amount: Number(member?.amount || current.amount || 0),
          status: String(member?.status || current.status || "pending"),
          source: member?.source || current.source || "diwaniya_qatya",
        });
      });
      return Array.from(map.values());
    };

    const collectSquadSplitMembers = (appData: any, targetSquadId: any) => {
      if (!targetSquadId) return [];
      const sid = String(targetSquadId);
      const squads = Array.isArray(appData.squads) ? appData.squads : [];
      const squad = squads.find((sq: any) => String(sq.id) === sid);
      const sources: any[] = [];

      if (squad) {
        [squad.membersList, squad.membersData, squad.membersDetails, squad.members, squad.participants].forEach((list: any) => {
          sources.push(...toMembersArray(list));
        });
      }

      (Array.isArray(appData.customers) ? appData.customers : []).forEach((c: any) => {
        const squadIds = [c.squadId, c.squadID, c.diwaniyaId, ...toArray(c.squadIds)].filter(Boolean).map(String);
        const memberships = toMembersArray(c.diwaniyaMemberships);
        const hasMembership = memberships.some((m: any) => String(m?.squadId || m?.id || m?.diwaniyaId || "") === sid);
        if (squadIds.includes(sid) || hasMembership) sources.push(c);
      });

      (Array.isArray(appData.geofenceJoinRequests) ? appData.geofenceJoinRequests : []).forEach((r: any) => {
        if (String(r.squadId) === sid && String(r.status || "").toLowerCase() === "approved") sources.push(r);
      });

      return normalizeSplitMembers(sources);
    };

    if (splitType) {
      newOrder.splitType = splitType;
      const requestSplitMembers = normalizeSplitMembers(
        Array.isArray(splitPayments) && splitPayments.length ? splitPayments : splitParticipants
      );
      if (requestSplitMembers.length > 0) {
        newOrder.splitParticipants = requestSplitMembers;
        newOrder.splitPayments = requestSplitMembers;
      }
    }

    try {
      const docRef = doc(db, "appData", "shared_company_data");
      const d = await getAppDataRef();

      if (!d.exists()) {
        console.error("[ORDER] shared_company_data document NOT FOUND");
        return res.status(500).json({ error: "فشل الوصول إلى قاعدة البيانات" });
      }

      const appData = d.data() || {};
      const orders = appData.orders || [];
      const customers = appData.customers || [];
      const squadsForSplit = appData.squads || [];
      const splitNotificationRecipients: any[] = [];
      let qatyaExternalPushPhones: string[] = [];
      if (isDiwaniyaQatya && squadId) {
        const squadMembers = normalizeSplitMembers([
          ...collectSquadSplitMembers(appData, squadId),
          ...(Array.isArray(newOrder.splitPayments) ? newOrder.splitPayments : []),
          ...(Array.isArray(newOrder.splitParticipants) ? newOrder.splitParticipants : []),
        ]);
        const customerClean = cleanSplitPhone(customerPhone);
        if (customerClean) {
          const hasCustomer = squadMembers.some((m: any) => cleanSplitPhone(m.phone) === customerClean);
          if (!hasCustomer) squadMembers.push({ id: `P-${customerClean}`, name: customerName || "أنت", phone: customerClean, amount: 0, status: "pending", source: "diwaniya_qatya" });
        }
        if (squadMembers.length > 0) {
          const equalAmount = Number((Number(total || 0) / squadMembers.length).toFixed(3));
          const preparedSquadMembers = squadMembers.map((m: any) => ({
            ...m,
            amount: Number(m.amount || 0) > 0 ? Number(m.amount) : equalAmount,
            status: String(m.status || "pending").toLowerCase() === "paid" ? "paid" : "pending",
            splitMode: "equal",
            source: m.source || "diwaniya_qatya",
          }));
          newOrder.splitParticipants = preparedSquadMembers;
          newOrder.splitPayments = preparedSquadMembers;
          newOrder.splitCount = preparedSquadMembers.length;
          newOrder.equalSplitAmount = equalAmount;
          splitNotificationRecipients.push(...preparedSquadMembers.filter((m: any) => cleanSplitPhone(m.phone)));
        }
      }
      const products = [
        ...(appData.products || []),
        ...(appData.supplierCopies || []),
      ];

      // Validate all items are currently active
      for (const item of items) {
        const product = products.find(
          (p: any) => p.id === item.productId || p.id === item.id,
        );
        if (product && product.isActive === false) {
          return res
            .status(400)
            .json({ error: `المنتج ${product.name} غير متوفر حالياً` });
        }
      }

      await updateAppDataAtomically((current) => {
        const orders = [...(current.orders || [])];
        const customers = [...(current.customers || [])];
        const squads = [...(current.squads || [])];
        
        orders.push(newOrder);

        let diwaniyaNotifications = Array.isArray(current.diwaniyaNotifications) ? current.diwaniyaNotifications : [];
        if (isDiwaniyaQatya && splitNotificationRecipients.length > 0) {
          const makerPhone = cleanPhone(customerPhone);
          qatyaExternalPushPhones = splitNotificationRecipients
            .map((m: any) => cleanPhone(m.phone))
            .filter((phone: string) => phone && phone !== makerPhone);
          diwaniyaNotifications = pushDiwaniyaNotifications(
            diwaniyaNotifications,
            splitNotificationRecipients
              .filter((m: any) => cleanPhone(m.phone) && cleanPhone(m.phone) !== makerPhone)
              .map((m: any) => ({
                type: "qatya_request",
                squadId: squadId || "",
                squadName: squadName || newOrder.squadName || "",
                toPhone: m.phone,
                fromPhone: customerPhone,
                fromName: customerName || "المعزب",
                title: `قطية ${squadName || newOrder.squadName || "الديوانية"} جاهزة`,
                message: "دش وحدد قطيتك.",
                meta: { orderId: newOrder.id, url: `/split/${newOrder.id}?phone=${cleanPhone(m.phone)}&tab=payment` }
              }))
          );
        }

        const cleanPhoneQuery = cleanPhone(customerPhone);
        let existingIndex = customers.findIndex((c: any) => cleanPhone(c.phone) === cleanPhoneQuery);

        if (existingIndex >= 0) {
          customers[existingIndex] = {
            ...customers[existingIndex],
            name: newOrder.customerName,
            address: newOrder.address,
            lastOrderDate: newOrder.createdAt,
          };
        } else {
          customers.push({
            id: "CUST-" + Date.now().toString(36),
            name: newOrder.customerName,
            phone: newOrder.customerPhone,
            address: newOrder.address,
            lastOrderDate: newOrder.createdAt,
            loyaltyPoints: 0,
            points: 0,
          });
        }

        let attributedSquad = isDiwaniyaQatya ? squadId : null;
        if (!attributedSquad && customerPhone) {
            const custSquad = squads.find((sq: any) =>
                 toMembersArray(sq.membersList).some((m: any) => cleanPhone(m.phone) === cleanPhoneQuery)
            );
            if (custSquad) attributedSquad = String(custSquad.id);
        }

        if (attributedSquad) {
           const sqIndex = squads.findIndex((s:any) => String(s.id) === String(attributedSquad));
           if (sqIndex > -1) {
               if (customerPhone) {
                   squads[sqIndex].membersList = toMembersArray(squads[sqIndex].membersList);
                   let mIndex = squads[sqIndex].membersList.findIndex((m:any) => cleanPhone(m.phone) === cleanPhoneQuery);
                   if (mIndex > -1) {
                       if (customerName && (!squads[sqIndex].membersList[mIndex].name || squads[sqIndex].membersList[mIndex].name === "عميل")) {
                           squads[sqIndex].membersList[mIndex].name = customerName;
                       }
                   } else {
                       squads[sqIndex].membersList.push({
                           phone: customerPhone,
                           name: customerName || "عميل",
                           points: 0
                       });
                       squads[sqIndex].members = squads[sqIndex].membersList.length;
                   }
               }
           }
        }
        return { orders, customers, squads, diwaniyaNotifications };
      });

      console.log(`[ORDER] Order ${newOrder.id} saved successfully`);
      if (!isReviewOrder) scheduleAdminOrderCreatedPush(newOrder);
      if (!isReviewOrder && (newOrder.paymentStatus === "paid" || String(newOrder.status || "").startsWith("تم الدفع"))) {
        void sendAdminPushDirectOnce({
          eventId: `safe-worker-payment-paid-${newOrder.id}`,
          ...adminPushText("payment_paid"),
          alertType: "payment_paid",
          orderId: newOrder.id,
          detail: { id: newOrder.id, amount: newOrder.total },
        });
      }
      if (isDiwaniyaQatya && qatyaExternalPushPhones.length > 0) {
        void sendDiwaniyaExternalPush({
          toPhones: qatyaExternalPushPhones,
          type: "qatya_request",
          ...diwaniyaPushText("qatya_request"),
          orderId: newOrder.id,
          squadId: squadId || "",
          detail: { squad: squadName || newOrder.squadName, people: Array.isArray(newOrder.splitParticipants) && newOrder.splitParticipants.length ? newOrder.splitParticipants.length : qatyaExternalPushPhones.length + 1 },
          url: `/split/${newOrder.id}`
        });
      }
      res.status(201).json(newOrder);
    } catch (e) {
      console.error("[ORDER] Critical error creating order:", e);
      res.status(500).json({ error: "حدث خطأ غير متوقع في الخادم" });
    }
  });

  // Test/debug surface: creates a fake order in live data. Admin-only.
  app.get("/api/create-test-split-order", adminRateLimit, adminAuthOnly, async (req, res) => {
    try {
      const d = await getAppDataRef();
      const data = d.data() || {};
      const orders = data.orders || [];
      const newOrder = {
        id: `ORD-TEST-${Date.now()}`,
        status: "قيد تجميع القطية",
        total: 100,
        customerPhone: "99999999",
        createdAt: new Date().toISOString(),
      };
      orders.push(newOrder);
      await updateAppData({ orders });
      res.json({ orderId: newOrder.id, message: "Order created successfully" });
    } catch (err) {
      res.status(500).json({ error: String(err) });
    }
  });

  // Split Payment Endpoint
  app.post("/api/create-split-payment", async (req, res) => {
    try {
      const { orderId, name, amount, customerMobile, customerEmail, baseUrl } = req.body;

      if (!orderId || !amount || isNaN(parseFloat(amount))) {
        console.error("[SPLIT] Invalid request params:", { orderId, amount });
        return res.status(400).json({ error: "بيانات الطلب غير مكتملة" });
      }

      console.log(
        `[SPLIT] Creating partial payment for Order ${orderId}: ${amount} KWD by ${name}`,
      );

      const data = await getAppDataForKeys(['orders', 'invoices']);
      const orders = data.orders || [];
      const invoices = data.invoices || [];

      let index = orders.findIndex(
        (o: any) =>
          String(o.id).trim().toUpperCase() ===
          String(orderId).trim().toUpperCase(),
      );
      let isInvoice = false;

      if (index === -1) {
        index = invoices.findIndex(
          (o: any) =>
            String(o.id).trim().toUpperCase() ===
            String(orderId).trim().toUpperCase(),
        );
        if (index !== -1) {
          isInvoice = true;
        }
      }

      if (index === -1) {
        console.error(`[SPLIT] Order/Invoice ${orderId} not found`);
        return res.status(400).json({ error: "الطلب غير موجود" });
      }

      const existingOrder = isInvoice ? invoices[index] : orders[index];

      const splitPayments = existingOrder.splitPayments || [];
      const orderTotal = Number(existingOrder.total) || 0;
      const totalPaid = splitPayments
        .filter((sp: any) => sp.status === "paid" || sp.status === "captured" || sp.status === "success")
        .reduce((sum: number, sp: any) => sum + (Number(sp.amount) || 0), 0);

      if (orderTotal > 0 && totalPaid >= orderTotal - 0.005) {
         return res.status(400).json({ error: "تم إكتمال دفع الفاتورة مسبقاً" });
      }

      const numericAmount = parseFloat(parseFloat(amount).toFixed(3));
      if (orderTotal > 0 && totalPaid + numericAmount > orderTotal + 0.005) {
         return res.status(400).json({ error: "المبلغ يتجاوز المتبقي من الفاتورة" });
      }

      const sanitizePhone = (p: string) => (p || "").replace(/\D/g, "").slice(-8);
      const reqPhone = sanitizePhone(customerMobile);

      // Allow multiple payments from same phone if it's a split and balance remains. 
      // The hasPaid check was blocking "Pay remaining" if same person tries again.
      const hasPaid = splitPayments.some((sp: any) => sanitizePhone(sp.phone) === reqPhone && sp.status === "paid");
      if (hasPaid && existingOrder.splitType !== "traditional" && existingOrder.splitType !== "roulette") {
         // If it's a general split or repay, we might want to allow it.
         // Actually, even in traditional, if they want to cover someone else, why not?
         // Let's just warn but allow, or allow for "Pay Remaining" specifically.
      }
      
      // Better: Just remove this check or make it more flexible. 
      // Most users won't accidentally pay twice, and if they want to pay more, we should let them.
      /*
      if (hasPaid) {
         return res.status(400).json({ error: "هذا الرقم قام بالدفع مسبقاً" });
      }
      */

      const rawApiKey = process.env.UPAYMENTS_API_KEY;
      if (!rawApiKey) {
        console.error("[SPLIT] UPAYMENTS_API_KEY is missing");
        return res.status(500).json({ error: "UPAYMENTS_API_KEY is missing." });
      }

      let cleanApiKey = rawApiKey.replace(/[^\x20-\x7E]/g, "").trim();
      if (cleanApiKey.toLowerCase().startsWith("bearer "))
        cleanApiKey = cleanApiKey.substring(7).trim();
      else if (cleanApiKey.toLowerCase().startsWith("token "))
        cleanApiKey = cleanApiKey.substring(6).trim();

      const uniqueSuffix =
        Date.now().toString(36).slice(-6) +
        Math.random().toString(36).substring(2, 6);
      const splitId = `S-${uniqueSuffix}`;

      const isSandbox =
        String(process.env.UPAYMENTS_MODE || "").toLowerCase() === "sandbox" ||
        String(process.env.UPAYMENTS_ENV || "").toLowerCase() === "sandbox" ||
        cleanApiKey.toLowerCase().includes("sandbox") ||
        cleanApiKey.startsWith("test_");
      const upaymentsApiUrl = isSandbox
        ? "https://sandboxapi.upayments.com/api/v1/charge"
        : "https://uapi.upayments.com/api/v1/charge";

      let protocol = req.headers["x-forwarded-proto"] || req.protocol;
      let host = req.headers["x-forwarded-host"] || req.get("host");
      let reqOrigin = baseUrl || req.get("origin");
      let devOrProdUrl = (reqOrigin && reqOrigin !== "null" && reqOrigin !== "undefined") ? reqOrigin : protocol + "://" + host;

      if (!devOrProdUrl || devOrProdUrl.includes("undefined") || devOrProdUrl === "null") {
        // Fallback to current domain if possible, otherwise use a safe default
        devOrProdUrl = protocol + "://" + host;
      }

      // If localhost, we might need a public proxy but for webhooks to hit this server 
      // the domain must be publicly accessible.
      
      // Ensure no trailing slash
      devOrProdUrl = devOrProdUrl.replace(/\/$/, "");

      const finalAmount = parseFloat(amount).toFixed(3);

      let generatedReturnUrl = `${devOrProdUrl}/api/payment-return/${orderId}-S-${splitId}/success`;
      let generatedCancelUrl = `${devOrProdUrl}/api/payment-return/${orderId}-S-${splitId}/failed`;
      // FIX: Use devOrProdUrl instead of hardcoded domain to ensure webhooks reach the correct environment!
      const generatedNotifyUrl = `${devOrProdUrl}/api/payment-webhook/${orderId}/${splitId}`;

      console.log(`[SPLIT] Generated Notify URL: ${generatedNotifyUrl}`);

      // Update with pending split info
      const newSplitEntry = {
        id: splitId,
        name: name || "Customer",
        phone: customerMobile || "",
        amount: numericAmount,
        status: "pending",
        date: new Date().toISOString(),
      };

      try {
        await updateAppDataAtomically((current) => {
           let orders = [...(current.orders || [])];
           let invoices = [...(current.invoices || [])];
           
           const upsertSplitEntry = (target: any) => {
              const reqCleanPhone = sanitizePhone(customerMobile);
              if (!target.splitPayments) target.splitPayments = [];
              const existingIdx = target.splitPayments.findIndex((sp: any) => sanitizePhone(sp.phone) === reqCleanPhone && String(sp.status || "").toLowerCase() !== "paid");
              if (existingIdx >= 0) {
                 target.splitPayments[existingIdx] = {
                    ...target.splitPayments[existingIdx],
                    id: target.splitPayments[existingIdx].id || splitId,
                    name: name || target.splitPayments[existingIdx].name || "Customer",
                    phone: customerMobile || target.splitPayments[existingIdx].phone || "",
                    amount: numericAmount,
                    status: "pending",
                    date: new Date().toISOString(),
                 };
              } else {
                 target.splitPayments.push(newSplitEntry);
              }
              if (!target.splitParticipants) target.splitParticipants = [];
              const participantIdx = target.splitParticipants.findIndex((sp: any) => sanitizePhone(sp.phone) === reqCleanPhone);
              if (participantIdx >= 0) {
                 target.splitParticipants[participantIdx] = { ...target.splitParticipants[participantIdx], amount: numericAmount, status: "pending" };
              }
           };

           let idx = orders.findIndex((o: any) => String(o.id).trim().toUpperCase() === String(orderId).trim().toUpperCase());
           if (idx !== -1) {
              upsertSplitEntry(orders[idx]);
              return { orders };
           } else {
              idx = invoices.findIndex((o: any) => String(o.id).trim().toUpperCase() === String(orderId).trim().toUpperCase());
              if (idx !== -1) {
                 upsertSplitEntry(invoices[idx]);
                 return { invoices };
              }
           }
           return null;
        });
      } catch (dbErr: any) {
        console.error("[SPLIT] Firestore Update Error:", dbErr);
        return res.status(500).json({
          error: "فشل تحديث بيانات الطلب في قاعدة البيانات",
          details: dbErr.message,
        });
      }

      const upaymentsPayload = {
        returnUrl: generatedReturnUrl,
        cancelUrl: generatedCancelUrl,
        notificationUrl: generatedNotifyUrl,
        language: "ar",
        paymentGateway: { src: "knet" },
        order: {
          id: splitId,
          currency: "KWD",
          amount: numericAmount,
        },
        reference: { id: splitId },
        customer: {
          uniqueId: customerMobile
            ? `cid_${customerMobile}`
            : `cid_${uniqueSuffix}`,
          name: name || "Customer",
          email: customerEmail || "Dr.Ahmad.Alfailakawi@gmail.com",
          mobile: customerMobile || "00000000",
        },
      };

      // Call UPAYMENTS via AXIOS for better timeout and error handling
      let paymentResponse: any;
      try {
        console.log(`[SPLIT] Calling UPayments API: ${upaymentsApiUrl}`);
        const chargeBody = JSON.stringify(upaymentsPayload);
        const response = await axios.post(upaymentsApiUrl, chargeBody, {
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
            Authorization: `Bearer ${cleanApiKey}`,
            ...upaymentsHmacHeaders("POST", upaymentsApiUrl, chargeBody),
          },
          timeout: 15000, // 15s timeout
        });
        paymentResponse = response.data;
      } catch (error: any) {
        const status = error.response?.status || 500;
        const errorData = error.response?.data || {};
        console.error("[SPLIT] External API Error:", status, errorData);
        if (isUPaymentsRateLimited(status, errorData)) {
          return res.status(503).json({ error: UPAYMENTS_BUSY_MESSAGE, retryAfterSeconds: 60 });
        }

        let errMsg =
          errorData.error || errorData.message || "فشل الاتصال بمزود الدفع";
        if (status === 401) errMsg = "مفتاح الربط الخاص بالدفع غير صالح";

        const safeStatus = status === 404 ? 400 : status;
        return res.status(safeStatus).json({
          error: errMsg,
          details: errorData,
        });
      }

      if (
        paymentResponse.status &&
        paymentResponse.data &&
        paymentResponse.data.link
      ) {
        console.log(
          `[SPLIT] Payment link created: ${paymentResponse.data.link}`,
        );
        res.json({ paymentLink: paymentResponse.data.link });
      } else {
        console.error("[SPLIT] Invalid response structure:", paymentResponse);
        res.status(500).json({
          error:
            "فشل في إنشاء الرابط: " +
            (paymentResponse.message || "استجابة غير صالحة من البوابة"),
          details: paymentResponse,
        });
      }
    } catch (e: any) {
      console.error("[SPLIT] Exception:", e);
      res.status(500).json({ error: e.message });
    }
  });

  // Payment Endpoint
  app.post("/api/create-payment", async (req, res) => {
    try {
      if (process.env.NODE_ENV !== "test" && await rejectCheckoutWhenStoreClosed(res)) return;

      const {
        amount,
        customerName,
        customerEmail,
        customerMobile,
        orderId,
        description,
        returnUrl,
        cancelUrl,
        notificationUrl,
        isPopup,
        baseUrl,
      } = req.body;

      if (orderId) {
        const d = await getAppDataRef();
        const data = d.data() || {};
        const orders = data.orders || [];
        const invoices = data.invoices || [];
        const existingOrder = [...orders, ...invoices].find((o: any) => paymentRecordMatches(o, orderId));
        if (
          existingOrder &&
          (existingOrder.paymentStatus === "paid" ||
            (existingOrder.status || "").startsWith("تم الدفع"))
        ) {
          return res.status(400).json({ error: "هذا الطلب/الفاتورة مدفوع بالفعل" });
        }
        // Refuse an amount lower than the stored total; any other case passes unchanged.
        if (shouldRejectPaymentAmount(existingOrder, amount)) {
          console.warn(`[PAYMENT] Amount ${amount} is below stored total for ${orderId}; refused.`);
          return res.status(400).json({ error: PAYMENT_AMOUNT_MISMATCH_MESSAGE });
        }
      }

      // Get API token from environment variable
      const rawApiKey = process.env.UPAYMENTS_API_KEY;

      if (!rawApiKey) {
        console.error(
          "[PAYMENT ERROR] UPAYMENTS_API_KEY is missing from environment variables.",
        );
        return res.status(500).json({
          error:
            "الرجاء إضافة مفتاح المبيعات الحقيقي (Live API Key) من UPayments في إعدادات التطبيق (Environment Variables) تحت اسم UPAYMENTS_API_KEY ليتم تفعيل الدفع بنجاح.",
        });
      }

      // Clean key and handle cases where 'Bearer ' might already be included
      let cleanApiKey = rawApiKey.replace(/[^\x20-\x7E]/g, "").trim();
      if (cleanApiKey.toLowerCase().startsWith("bearer ")) {
        cleanApiKey = cleanApiKey.substring(7).trim();
      } else if (cleanApiKey.toLowerCase().startsWith("token ")) {
        cleanApiKey = cleanApiKey.substring(6).trim();
      }

      if (cleanApiKey.length === 0) {
        console.error(
          "[PAYMENT] INVALID KEY DETECTED - User might have pasted dots/bullets instead of actual key.",
        );
        return res.status(400).json({
          error:
            "مفتاح الربط الخاص بالدفع غير صالح. يبدو أنك قمت بنسخ نقاط (••••) بدلاً من المفتاح الحقيقي. يرجى التأكد من نسخ المفتاح الفعلي من لوحة تحكم UPayments ولصقه في إعدادات التطبيق.",
        });
      }

      // Ensure absolutely unique track ID for KNET by using timestamp and random string (max length 20 chars total)
      const uniqueSuffix =
        Date.now().toString(36).slice(-6) +
        Math.random().toString(36).substring(2, 6);
      const knetTrackId = `O-${uniqueSuffix}`;

      // Define base url depending on if it contains sandbox markers
      const isSandbox =
        String(process.env.UPAYMENTS_MODE || "").toLowerCase() === "sandbox" ||
        String(process.env.UPAYMENTS_ENV || "").toLowerCase() === "sandbox" ||
        cleanApiKey.toLowerCase().includes("sandbox") ||
        cleanApiKey.startsWith("test_");

      // Prefer standard production endpoint
      const upaymentsApiUrl = isSandbox
        ? "https://sandboxapi.upayments.com/api/v1/charge"
        : "https://uapi.upayments.com/api/v1/charge";

      // Log token details (truncated for security) to help debug 401 errors
      console.log(
        `[PAYMENT] UPAYMENTS_API_KEY exists: ${!!process.env.UPAYMENTS_API_KEY}, length: ${rawApiKey.length}`,
      );
      const tokenPrefix = cleanApiKey.substring(0, 5) + "...";
      console.log(
        `[PAYMENT] Creating payment with isSandbox=${isSandbox}, token starts with ${tokenPrefix}, Url: ${upaymentsApiUrl}`,
      );

      let protocol = req.headers["x-forwarded-proto"] || req.protocol;
      let host = req.headers["x-forwarded-host"] || req.get("host");
      let reqOrigin = baseUrl || req.get("origin");
      let devOrProdUrl = (reqOrigin && reqOrigin !== "null" && reqOrigin !== "undefined") ? reqOrigin : protocol + "://" + host;

      if (!devOrProdUrl || devOrProdUrl.includes("undefined") || devOrProdUrl === "null") {
        devOrProdUrl = "https://alturathkw.shop"; // fallback only
      }
      
      // If localhost, fallback to public url for Upayments to accept it
      if (devOrProdUrl.includes("localhost")) {
        devOrProdUrl = "https://alturathkw.shop";
      }
      
      // Ensure no trailing slash
      devOrProdUrl = devOrProdUrl.replace(/\/$/, "");

      // Return browser to whichever environment initiated the payment
      const generatedReturnUrl = `${devOrProdUrl}/api/payment-return/${orderId}/success`;
      const generatedCancelUrl = `${devOrProdUrl}/api/payment-return/${orderId}/failed`;
      // Webhooks MUST go to production to bypass sandbox blocking!
      // Use devOrProdUrl instead of hardcoded domain
      const generatedNotifyUrl = `${devOrProdUrl}/api/payment-webhook/${orderId}`;

      const finalReturnUrl = generatedReturnUrl;
      const finalCancelUrl = generatedCancelUrl;
      const finalNotificationUrl = generatedNotifyUrl;

      console.log(
        `[PAYMENT] URLs generated - Return: ${finalReturnUrl}, Notify: ${finalNotificationUrl}`,
      );

      const rawFinalAmount = parseFloat(amount).toFixed(3);
      const finalAmount = parseFloat(rawFinalAmount);

      // Save payment ID with a narrow shard update so payment-link creation does not wait for full app data.
      await updateAppDataAtomically((current) => {
        const orders = [...(current.orders || [])];
        const invoices = [...(current.invoices || [])];
        const index = orders.findIndex((o: any) => paymentRecordMatches(o, orderId));
        const invoiceIndex = invoices.findIndex((o: any) => paymentRecordMatches(o, orderId));
        if (index !== -1) {
          orders[index] = { ...orders[index], paymentId: knetTrackId, lastPaymentAmount: finalAmount };
          return { orders };
        }
        if (invoiceIndex !== -1) {
          invoices[invoiceIndex] = { ...invoices[invoiceIndex], paymentId: knetTrackId, lastPaymentAmount: finalAmount };
          return { invoices };
        }
        return null;
      }, ["orders", "invoices"]);

      // Check if amount is valid for UPayments (min 0.001 KWD)
      if (finalAmount < 0.001) {
        console.log(
          `[PAYMENT] Skipping UPayments for 0 or small amount: ${finalAmount}`,
        );
        // If it's 0, we treat it as a pre-paid/free successful transaction
        return res.json({
          success: true,
          paymentLink: `${devOrProdUrl}/api/payment-return/${orderId}/success${isPopup ? "?isPopup=true" : ""}`,
        });
      }

      // Define the Upayments mapped payload
      const upaymentsPayload = {
        returnUrl: finalReturnUrl,
        cancelUrl: finalCancelUrl,
        notificationUrl: finalNotificationUrl,
        language: "ar",
        paymentGateway: { src: "knet" },
        order: {
          id: knetTrackId,
          currency: "KWD",
          amount: finalAmount,
        },
        reference: { id: orderId },
        customer: {
          uniqueId: customerMobile
            ? `cid_${customerMobile}`
            : `cid_${uniqueSuffix}`,
          name: customerName || "Customer",
          email: customerEmail || "Dr.Ahmad.Alfailakawi@gmail.com",
          mobile: customerMobile || "00000000",
        },
      };

      let paymentResponse: any;
      try {
        const chargeBody = JSON.stringify(upaymentsPayload);
        const apiRes = await axios.post(upaymentsApiUrl, chargeBody, {
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
            Authorization: `Bearer ${cleanApiKey}`,
            ...upaymentsHmacHeaders("POST", upaymentsApiUrl, chargeBody),
          },
          timeout: 15000,
        });
        paymentResponse = apiRes.data;
      } catch (error: any) {
        const status = error.response?.status || 500;
        const errorData = error.response?.data || {};
        console.error("[PAYMENT] UPayments API Error:", status, errorData);
        if (isUPaymentsRateLimited(status, errorData)) {
          return res.status(503).json({ error: UPAYMENTS_BUSY_MESSAGE, retryAfterSeconds: 60 });
        }

        if (status === 401) {
          return res.status(500).json({
            error:
              "مفتاح الربط الخاص بالدفع غير صالح، يرجى التأكد من الـ API Key الخاص بـ UPayments.",
          });
        }

        const errMsg =
          errorData.error || errorData.message || `UPayments Error: ${status}`;
        return res.status(status).json({ error: errMsg, details: errorData });
      }

      if (
        paymentResponse.status &&
        paymentResponse.data &&
        paymentResponse.data.link
      ) {
        res.json({ paymentLink: paymentResponse.data.link });
      } else {
        console.error("[PAYMENT] Failed to generate link:", paymentResponse);
        res.status(500).json({
          error: paymentResponse.data?.error || "Failed to create payment link",
        });
      }
    } catch (err: any) {
      console.error("Error creating payment:", err);
      res
        .status(500)
        .json({ error: "Failed to create payment", details: err.message });
    }
  });

  // Update Payment Link
  app.put("/api/orders/:id/payment-link", async (req, res) => {
    try {
      const { id } = req.params;
      const { paymentLink } = req.body;
      if (!paymentLink) return res.status(400).json({ error: "No link" });

      await updateAppDataAtomically((current) => {
        let orders = [...(current.orders || [])];
        const index = orders.findIndex((o: any) => o.id === id);
        if (index !== -1) {
          orders[index].paymentLink = paymentLink;
          return { orders };
        }
        return null;
      });
      res.json({ success: true });
    } catch (e) {
      res.status(500).json({ error: "Failed to save link" });
    }
  });

  // Join Roulette
  app.post("/api/orders/:id/join-roulette", async (req, res) => {
    try {
      const { id } = req.params;
      const { name, phone } = req.body;
      const cleanName = String(name || "").trim();
      const cleanQPhone = cleanPhone(phone);
      if (!cleanName) return res.status(400).json({ error: "Missing name" });
      if (cleanQPhone.length !== 8) return res.status(400).json({ error: "Invalid phone" });

      await updateAppDataAtomically((current) => {
        let orders = [...(current.orders || [])];
        const index = orders.findIndex((o: any) => o.id === id);
        if (index !== -1) {
          if (!orders[index].splitParticipants) {
            orders[index].splitParticipants = [];
          }
          const normalizedJoinName = cleanName.toLowerCase();
          if (
            !orders[index].splitParticipants.some((p: any) => String(p.name || "").trim().toLowerCase() === normalizedJoinName || cleanPhone(p.phone) === cleanQPhone)
          ) {
            orders[index].splitParticipants.push({
              name: cleanName,
              phone: cleanQPhone,
              joinedAt: new Date().toISOString(),
            });
            return { orders };
          }
        }
        return null;
      });
      res.json({ success: true });
    } catch (e) {
      res.status(500).json({ error: "Failed to join roulette" });
    }
  });

  // Spin Roulette
  app.post("/api/orders/:id/spin-roulette", async (req, res) => {
    try {
      const { id } = req.params;
      const docRef = doc(db, "appData", "shared_company_data");
      const d = await getAppDataRef();
      const appData = d.data() || {};
      let orders = appData.orders || [];
      const index = orders.findIndex((o: any) => o.id === id);
      if (index === -1)
        return res.status(400).json({ error: "Order not found" });
      const existingOrder = orders[index];
      const existingParticipants = Array.isArray(existingOrder?.splitParticipants) ? existingOrder.splitParticipants : [];
      if (!existingOrder?.rouletteLoser && existingParticipants.length < 2) {
        return res.status(400).json({ error: "Need at least two participants" });
      }

      let loserName = "";
      let roulettePushPhones: string[] = [];
      let rouletteSquadId = "";
      let rouletteSquadName = "";
      await updateAppDataAtomically((current) => {
        let orders = [...(current.orders || [])];
        const index = orders.findIndex((o: any) => o.id === id);
        if (index === -1) return null;

        const order = orders[index];
        if (order.rouletteLoser) {
          loserName = order.rouletteLoser;
          return null;
        }
        if (!order.splitParticipants || order.splitParticipants.length < 2) return null;

        const loserIndex = Math.floor(Math.random() * order.splitParticipants.length);
        const loser = order.splitParticipants[loserIndex];

        orders[index].rouletteLoser = loser.name;
        orders[index].rouletteSpunAt = new Date().toISOString();
        loserName = loser.name;
        rouletteSquadId = String(order.squadId || "");
        rouletteSquadName = String(order.squadName || "");
        roulettePushPhones = (order.splitParticipants || [])
          .map((p: any) => cleanPhone(p.phone))
          .filter(Boolean);

        const squads = Array.isArray(current.squads) ? [...current.squads] : [];
        if (rouletteSquadId) {
          const sIdx = squads.findIndex((s: any) => String(s.id) === String(rouletteSquadId));
          if (sIdx > -1) {
            const sq = { ...squads[sIdx] };
            sq.membersList = toMembersArray(sq.membersList);
            const lPhone = cleanPhone(loser.phone || "");
            const mIdx = sq.membersList.findIndex((m: any) => (lPhone && cleanPhone(m.phone) === lPhone) || m.name === loser.name);
            if (mIdx > -1) {
              const m = { ...sq.membersList[mIdx] };
              m.lossesCount = (m.lossesCount || 0) + 1;
              sq.membersList[mIdx] = m;
            } else {
              sq.membersList.push({
                phone: lPhone,
                name: loser.name,
                lossesCount: 1,
                orderCount: 0,
                score: 100,
                checkedInAt: new Date().toISOString()
              });
            }
            squads[sIdx] = sq;
          }
        }

        return { orders, squads };
      });

      if (!loserName) {
        return res.status(400).json({ error: "Need at least two participants" });
      }

      if (loserName && roulettePushPhones.length > 0) {
        void sendDiwaniyaExternalPush({
          toPhones: roulettePushPhones,
          type: "roulette_result",
          ...diwaniyaPushText("roulette_result"),
          orderId: id,
          squadId: rouletteSquadId,
          detail: { name: loserName, squad: rouletteSquadName },
          url: `/track/${id}`,
        });
      }

      res.json({ success: true, loser: loserName });
    } catch (e) {
      res.status(500).json({ error: "Failed to spin roulette" });
    }
  });

  // Payment Webhook
  app.post(
    ["/api/payment-webhook/:pathOrderId/:pathSplitId", "/api/payment-webhook/:pathOrderId", "/api/payment-webhook", "/api/webhook/upayments"],
    upaymentsWebhookGate(),
    async (req, res) => {
      // Basic sanity check / structural boundary for webhook
      // Verify payment webhook token securely if configured in environment
      if (process.env.UPAYMENTS_TOKEN) {
         const authHeader = req.headers['authorization'];
         if (authHeader !== `Bearer ${process.env.UPAYMENTS_TOKEN}`) return res.status(401).send();
      }
      try {
        console.log(
          `[PAYMENT] Webhook received at ${new Date().toISOString()}:`,
          JSON.stringify(req.body),
        );

        const pathOrder = req.params?.pathOrderId as string;
        const pathSplit = req.params?.pathSplitId as string;
        const queryId =
          (req.query.order_id as string) || (req.query.TrackID as string);
        let orderId = pathOrder || queryId;
        let splitId = pathSplit || "";

        if (!orderId && req.body?.reference?.id) {
          orderId = req.body.reference.id;
        }

        if (!orderId && req.body?.order_id) {
          orderId = req.body.order_id;
        }

        if (orderId && typeof orderId === "string" && orderId.includes("?")) {
          const parts = orderId.split("?");
          orderId = parts[0];
        }

        console.log(`[PAYMENT] Processing webhook for orderId: ${orderId}`);

        let statusStr = String(
          req.body?.status ||
            req.body?.result ||
            req.body?.Result ||
            req.query?.status ||
            req.query?.result ||
            req.query?.Result ||
            "",
        )
          .toUpperCase()
          .trim();
        if (statusStr.includes("?")) statusStr = statusStr.split("?")[0];
        const status =
          ["SUCCESS", "CAPTURED", "PAID", "APPROVED", "SUCCESSFUL", "TRUE", "AUTHORIZED", "HOSTED_SUCCESS", "1"].includes(
            statusStr,
          ) ||
          req.body?.status === true ||
          req.body?.status === 1 ||
          String(req.body?.status).toUpperCase() === "SUCCESS" ||
          String(req.body?.result).toUpperCase() === "SUCCESS" ||
          String(req.body?.Result).toUpperCase() === "SUCCESS" ||
          String(req.body?.Status).toUpperCase() === "SUCCESS";

        if (orderId) {
          // A webhook body can be posted by anyone, and not every "not success" is a failure
          // (KNET's Duplicate_Merchant_Track_ID only means the same page was opened twice).
          // UPayments' own answer decides; without one, only a plain failure is recorded.
          const claim = { ...req.query, ...req.body };
          const verdict = status
            ? await confirmAnnouncedPayment(orderId, splitId, claim)
            : await verifyGatewaySuccess(orderId, splitId, claim);
          const outcome = verdict !== "unknown" ? verdict : !status && isPlainFailure([statusStr]) ? "failed" : "unknown";
          if (outcome !== "unknown") {
            await handlePaymentUpdate(orderId, splitId, outcome === "paid", req.body);
          }
        }
        res.json({ success: true });
      } catch (e) {
        console.error("[PAYMENT] Webhook processing error:", e);
        res.status(500).json({ error: "Webhook Error" });
      }
    },
  );

  // Payment Success Handler
  app.all(
    [
      "/api/payment-return",
      "/api/payment-return/:orderId",
      "/api/payment-return/:orderId/:pathStatus",
    ],
    async (req, res) => {
      try {
        const bodyOrder = req.body?.order_id || req.body?.reference?.id;
        const queryOrder = req.query?.order_id as string;

        let orderId = req.params.orderId || queryOrder || bodyOrder || "";
        let splitId = (req.query.splitId as string) || (req.query.SplitID as string) || "";

        // Fallback if orderId has '?'
        if (typeof orderId === "string" && orderId.includes("?")) {
          orderId = orderId.split("?")[0];
        }

        let isSplit = !!splitId;
        let originalOrderId = String(orderId);
        let baseOrderId = originalOrderId.toUpperCase();
        
        // Radical Fix: Ensure baseOrderId is correctly stripped of split suffixes even with complex IDs
        if (baseOrderId.includes("-S-")) {
           isSplit = true;
           const parts = originalOrderId.split("-S-");
           if (parts.length > 2) {
              // Format was ORDER_ID-S-S-UNIQUE
              baseOrderId = parts[0].toUpperCase();
              if (!splitId) splitId = "S-" + parts[2];
           } else if (parts.length === 2) {
              // Format might be ORDER_ID-S-UNIQUE
              baseOrderId = parts[0].toUpperCase();
              if (!splitId) splitId = parts[1];
           }
        }

        // Gather all possible status indicators
        const searchParams = new URL(
          req.protocol + "://" + req.get("host") + req.originalUrl,
        ).searchParams;

        let statusFields = [
          req.params?.pathStatus,
          searchParams.get("payment"),
          searchParams.get("result"),
          searchParams.get("Result"),
          searchParams.get("status"),
          req.body?.payment,
          req.body?.result,
          req.body?.Result,
          req.body?.status,
        ];

        const pathStatus = (req.params?.pathStatus || "").toLowerCase();

        // لا نعتبر Apple Pay / OTP / redirect intermediate فشل إلا إذا كان الفشل صريحًا.
        let isExplicitFailure = isPlainFailure(statusFields);
        let isExplicitSuccess = statusFields.some((x) => {
          if (!x) return false;
          let s = String(x).toUpperCase().trim();
          if (s.includes("?")) s = s.split("?")[0];
          return (
            ["SUCCESS", "CAPTURED", "PAID", "APPROVED", "SUCCESSFUL", "AUTHORIZED", "TRUE", "HOSTED_SUCCESS", "1"].includes(
              s,
            ) || s === "TRUE" || s === "SUCCESS" || s === "SUCCESSFUL" || s === "1"
          );
        });

        if (pathStatus === "success") {
          isExplicitSuccess = true;
          isExplicitFailure = false;
        } else if (pathStatus === "failed" || pathStatus === "cancel") {
          isExplicitFailure = true;
          isExplicitSuccess = false;
        }

        // The URL alone is not proof of payment: anyone could open .../success by hand.
        // Only UPayments' own answer marks the order paid; an unclear answer stays "pending".
        // Any other result (KNET's Duplicate_Merchant_Track_ID, for one) is asked about too: it says
        // nothing about the invoice, so it must never be written down as a failed payment.
        let verificationPending = false;
        if (orderId && !isExplicitFailure) {
          const claim = { ...req.query, ...req.body };
          const verdict = await verifyGatewaySuccess(String(orderId), splitId, claim);
          isExplicitSuccess = verdict === "paid";
          isExplicitFailure = verdict === "failed";
          verificationPending = verdict === "unknown";
        }

        let phone = "";
        // Unconfirmed: leave the order as it is (pending) for the webhook or a later check,
        // rather than writing it off as failed.
        if (orderId && !verificationPending) {
          const callbackPayload = { ...req.body, ...req.query };
          if (!isSplit && (isExplicitSuccess || isExplicitFailure)) {
            await syncRootPaymentDocsFast(baseOrderId, isExplicitSuccess, callbackPayload);
            void handlePaymentUpdate(orderId, splitId, isExplicitSuccess, callbackPayload);
          } else {
            await handlePaymentUpdate(orderId, splitId, isExplicitSuccess, callbackPayload);
          }
        }
        
        if (false) {
          const docRef = doc(db, "appData", "shared_company_data");
          const d = await getAppDataRef();
          const appData = d.data() || {};
          let orders = appData.orders || [];
          let invoices = appData.invoices || [];
          const orderIndex = orders.findIndex((o: any) => String(o.id).toUpperCase() === baseOrderId);
          const invoiceIndex = invoices.findIndex((o: any) => String(o.id).toUpperCase() === baseOrderId);

          let updated = false;

          if (orderIndex !== -1) {
            phone =
              orders[orderIndex].customerPhone ||
              orders[orderIndex].phone ||
              "";
            const currentStatusRaw = String(orders[orderIndex].status || "");
            const currentStatus = currentStatusRaw.toLowerCase();
            const terminalStates = ["ملغي", "cancelled", "تم التوصيل", "delivered", "مرفوض", "rejected"];
            if (terminalStates.some(state => currentStatus.includes(state))) {
               console.log(`[PAYMENT_RETURN] Ignoring update for terminal order ${baseOrderId} with status ${currentStatusRaw}`);
               isExplicitSuccess = false;
            }

            if (isSplit) {
              if (!orders[orderIndex].splitPayments) orders[orderIndex].splitPayments = [];
              const splitIdx = orders[orderIndex].splitPayments.findIndex((s: any) => {
                const sid = String(s.id).toUpperCase();
                const target = String(splitId).toUpperCase();
                return sid === target || sid === `S-${target}` || target === `S-${sid}` || (sid.length > 5 && target.includes(sid));
              });
              
              if (splitIdx !== -1) {
                 if (isExplicitSuccess && orders[orderIndex].splitPayments[splitIdx].status !== "paid") {
                    orders[orderIndex].splitPayments[splitIdx].status = "paid";
                    orders[orderIndex].splitPayments[splitIdx].datePaid = new Date().toISOString();
                    
                    // Update totalSpent immediately, but DO NOT add loyalty points yet
                    const payer = orders[orderIndex].splitPayments[splitIdx];
                    const cPhone = cleanPhone(payer.phone);
                    if (cPhone) {
                       const customers = appData.customers || [];
                       const existingCustIdx = customers.findIndex((c: any) => cleanPhone(c.phone) === cPhone);
                       if (existingCustIdx === -1) {
                         customers.push({
                           id: "CUST-" + Date.now().toString(36) + Math.random().toString(36).slice(-4),
                           name: payer.name || "صديق عميل",
                           phone: payer.phone,
                           acquired_via_split: true,
                           createdAt: new Date().toISOString(),
                           totalSpent: Number(payer.amount) || 0,
                           loyaltyPoints: 0, // Wait until fully paid to add points
                         });
                       } else {
                         customers[existingCustIdx].totalSpent = (Number(customers[existingCustIdx].totalSpent) || 0) + (Number(payer.amount) || 0);
                         customers[existingCustIdx].lastUpdated = new Date().toISOString();
                       }
                       appData.customers = customers; // Ensure reference updates
                    }
                    
                    const totalPaid = orders[orderIndex].splitPayments
                      .filter((s: any) => s.status === "paid")
                      .reduce((sum: number, s: any) => sum + (Number(s.amount) || 0), 0);
                    
                    const totalPaidFils = Math.round(totalPaid * 1000);
                    const orderTotalFils = Math.round((Number(orders[orderIndex].total) || 0) * 1000);

                    if (totalPaidFils >= orderTotalFils - 5) {
                      orders[orderIndex].status = "تم الدفع بنجاح";
                      orders[orderIndex].paymentStatus = "paid";
                      orders[orderIndex].paidAt = new Date().toISOString();
                      
                      // Now that the ENTIRE order is fully paid, distribute loyalty points to all contributors!
                      orders[orderIndex].splitPayments.filter((s: any) => s.status === "paid").forEach((p: any) => {
                          const cleanP = cleanPhone(p.phone);
                          if (cleanP && appData.customers) {
                              const eIdx = appData.customers.findIndex((c: any) => cleanPhone(c.phone) === cleanP);
                              if (eIdx !== -1) {
                                  appData.customers[eIdx].loyaltyPoints = (Number(appData.customers[eIdx].loyaltyPoints) || 0) + (Number(p.amount) || 0);
                              }
                          }
                      });
                    }
                    updated = true;
                    console.log(`[PAYMENT] Split ${splitId} for Order ${baseOrderId} marked paid via return URL`);
                  } else if (isExplicitFailure) {
                    if (orders[orderIndex].splitPayments[splitIdx].status !== "paid") {
                      orders[orderIndex].splitPayments[splitIdx].status = "failed";
                      updated = true;
                    }
                 }
              }
            } else if (
              currentStatus === "فشل في عملية الدفع" ||
              currentStatus === "جديد" ||
              currentStatus === "بانتظار الدفع" ||
              currentStatus === "قيد تجميع القطية" ||
              (currentStatus || "").includes("ملغي")
            ) {
	              if (isExplicitFailure) {
	                orders[orderIndex].status = "فشل في عملية الدفع";
	                orders[orderIndex].paymentStatus = "failed";
	                orders[orderIndex].failedAt = new Date().toISOString();
	                orders[orderIndex].paymentUpdatedAt = new Date().toISOString();
	                updated = true;
	                console.log(
	                  `[PAYMENT] Order ${orderId} marked as failed via explicitly cancelled return URL`,
                );
              } else if (isExplicitSuccess) {
                if (orders[orderIndex].paymentStatus !== "paid" && !orders[orderIndex].status.startsWith("تم الدفع")) {
	                  orders[orderIndex].status = "تم الدفع بنجاح";
	                  orders[orderIndex].paymentStatus = "paid";
	                  orders[orderIndex].paidAt = new Date().toISOString();
	                  orders[orderIndex].paymentUpdatedAt = new Date().toISOString();
	                  orders[orderIndex].transactionId =
                    req.body?.reference?.id ||
                    req.body?.TrackID ||
                    req.query?.TrackID ||
                    req.body?.order_id ||
                    req.query?.order_id ||
                    "upayments_auth";
                  updated = true;
                  console.log(
                    `[PAYMENT] Order ${orderId} marked as PAID via synchronous return URL (Webhook may have failed due to 403)`,
                  );
                  
                  // Auto-fill splitPayments so the UI sees it as fully paid
                  if (!orders[orderIndex].splitPayments) orders[orderIndex].splitPayments = [];
                  const localTotalPaid = orders[orderIndex].splitPayments
                    .filter((s: any) => String(s.status).toLowerCase() === "paid")
                    .reduce((sum: number, s: any) => sum + (Number(s.amount) || 0), 0);
                    const remainder = Number(orders[orderIndex].total) - localTotalPaid;
                    if (remainder >= 0.005) {
                      orders[orderIndex].splitPayments.push({
                        id: "S-" + Date.now().toString(36),
                        name: "مكمل الفاتورة",
                        phone: orders[orderIndex].customerPhone || "00000000",
                        amount: remainder,
                        status: "paid",
                        date: new Date().toISOString(),
                        paymentId: orders[orderIndex].transactionId
                      });
                    }
                  }

                  // Update customer points
                  const cPhone = cleanPhone(orders[orderIndex].customerPhone);
                  const custIdx = appData.customers?.findIndex(
                    (c: any) => cleanPhone(c.phone) === cPhone,
                  );
                  if (custIdx !== -1) {
                    const amountPaid = orders[orderIndex].lastPaymentAmount !== undefined ? Number(orders[orderIndex].lastPaymentAmount) : Number(orders[orderIndex].total) || 0;
                    appData.customers[custIdx].totalSpent =
                      (Number(appData.customers[custIdx].totalSpent) || 0) +
                      amountPaid;
                    appData.customers[custIdx].loyaltyPoints =
                      (Number(appData.customers[custIdx].loyaltyPoints) || 0) +
                      amountPaid;
                    appData.customers[custIdx].lastUpdated = new Date().toISOString();
                  }
                }
              } else {
                console.log(`[PAYMENT] Order ${orderId} unverified return status`);
              }
            }

          if (invoiceIndex !== -1) {
            if (!phone) phone = invoices[invoiceIndex].customerPhone || invoices[invoiceIndex].phone || "";
            const currentStatus = invoices[invoiceIndex].status;
            const normalizedInvoiceId = String(orderId).toUpperCase();
            const invoiceIndexes = invoices.map((inv: any, idx: number) => String(inv.id).toUpperCase() === normalizedInvoiceId ? idx : -1).filter((idx: number) => idx !== -1);

            if (currentStatus === "جديد" || currentStatus === "بانتظار الدفع" || currentStatus === "تم الدفع بنجاح") {
              const transactionId = req.body?.reference?.id || req.body?.TrackID || req.query?.TrackID || "upayments_auth";
	              if (isExplicitFailure) {
	                invoiceIndexes.forEach((idx: number) => {
	                  invoices[idx].status = "فشل في عملية الدفع";
	                  invoices[idx].paymentStatus = "failed";
	                  invoices[idx].failedAt = new Date().toISOString();
	                  invoices[idx].paymentUpdatedAt = new Date().toISOString();
	                  invoices[idx].transactionId = transactionId;
	                });
	                updated = true;
	              } else if (isExplicitSuccess) {
	                invoiceIndexes.forEach((idx: number) => {
	                  invoices[idx].status = "تم الدفع بنجاح";
	                  invoices[idx].paymentStatus = "paid";
	                  invoices[idx].paidAt = new Date().toISOString();
	                  invoices[idx].paymentUpdatedAt = new Date().toISOString();
	                  invoices[idx].transactionId = transactionId;
	                });
                updated = true;
              }
            }
          }

          if (updated) {
            await updateAppData({ orders, invoices, customers: appData.customers || [] });
          }
        }

        // Target Base URL
        let rProtocol = req.headers["x-forwarded-proto"] || req.protocol;
        let rHost = req.headers["x-forwarded-host"] || req.get("host");
        let baseUrl = req.get("origin") || rProtocol + "://" + rHost;
        if (!baseUrl || baseUrl.includes("undefined"))
          baseUrl = "https://alturathkw.shop";

        // Append success or fail for frontend alert
        let paymentParam = isExplicitFailure
          ? "failed"
          : isExplicitSuccess
            ? "success"
            : "pending";

        // Double check only for unclear gateway statuses; explicit success/failure was already written above.
        if (orderId && !isExplicitSuccess && !isExplicitFailure) {
           try {
              const d = await getAppDataRef();
              const reqData = d.data() || {};
              const dbOrders = reqData.orders || [];
              const oIdx = dbOrders.findIndex((o: any) => String(o.id).toUpperCase() === baseOrderId);
              if (oIdx !== -1) {
                 if (isSplit && dbOrders[oIdx].splitPayments) {
                    const splitIdx = dbOrders[oIdx].splitPayments.findIndex((s: any) => String(s.id).toUpperCase() === String(splitId).toUpperCase() || String(s.id).toUpperCase() === `S-${String(splitId).toUpperCase()}` || String(splitId).toUpperCase().includes(String(s.id).toUpperCase()));
                    if (splitIdx !== -1 && dbOrders[oIdx].splitPayments[splitIdx].status === "paid") {
                       paymentParam = "success";
                       isExplicitFailure = false;
                       isExplicitSuccess = true;
                    }
                 } else {
                    if (dbOrders[oIdx].paymentStatus === "paid" || (dbOrders[oIdx].status || "").startsWith("تم الدفع")) {
                       paymentParam = "success";
                       isExplicitFailure = false;
                       isExplicitSuccess = true;
                    }
                 }
              }
           } catch(e) {}
        }
        
        // Neutralize any HTML/JS breakout characters before these
        // request-controlled values are interpolated into the HTML response
        // below. Legitimate order IDs (alphanumerics + dashes) and base URLs
        // are unaffected.
        baseOrderId = baseOrderId.replace(/[^A-Za-z0-9_-]/g, "");
        baseUrl = baseUrl.replace(/[<>"'`\\\s]/g, "");
        let trackUrl = `${baseUrl}/track?order_id=${baseOrderId}&payment=${paymentParam}`;
        if (isSplit) {
           trackUrl = `${baseUrl}/split/${baseOrderId}?payment=${paymentParam}`;
        }

        // We removed the immediate redirect so the beautiful HTML screen always appears.

        console.log(
          `[PAYMENT] Showing return page for order ${orderId} (Failure detected: ${isExplicitFailure}, status: ${paymentParam})`,
        );

        return res.type("html").send(`
            <!DOCTYPE html>
            <html dir="rtl" lang="ar">
            <head>
                ${PAYMENT_RETURN_HEAD}
                <title>حالة الدفع</title>
            </head>
            <body>
                <div class="room"><main class="card">
                    ${PAYMENT_RETURN_KICKER}
                    <div id="loading" role="status">${PAYMENT_RETURN_WAITING}</div>
                    <div id="content" style="display: none;">
                        <div class="icon ${isExplicitFailure ? "error" : "success"}">
                            ${isExplicitFailure ? "✖" : "✔"}
                        </div>
                        <h1>${isExplicitFailure ? "فشلت عملية الدفع" : "تم الدفع بنجاح"}</h1>
                        <p class="lead">${isExplicitFailure ? "نعتذر، لم نتمكن من إتمام عملية الدفع." : "شكراً لك، تم تأكيد طلبك بنجاح."}</p>
                        <a href="${trackUrl}" class="btn" onclick="closePopupAndRedirect(event)">العودة إلى الموقع</a>
                    </div>
                </main></div>
                ${PAYMENT_RETURN_SADU}
                <script>
                    try {
                        localStorage.setItem("track_order_id", "${baseOrderId}");
                        localStorage.setItem("track_status", "${paymentParam}");
                        if ("${paymentParam}" === "success" || "${paymentParam}" === "paid") {
                            localStorage.setItem("post_payment_open_order_id", "${baseOrderId}");
                        }
                    } catch(e) {}

                    function closePopupAndRedirect(e) {
                        if (e) e.preventDefault();
                        const targetUrl = e ? e.currentTarget.href : "${trackUrl}";
                        
                        try {
                            if (window.opener && !window.opener.closed) {
                                window.opener.postMessage(JSON.stringify({ type: 'payment_return', orderId: '${baseOrderId}', payment: '${paymentParam}' }), '*');
                                window.opener.postMessage({ type: 'PAYMENT_COMPLETE', url: targetUrl, orderId: '${baseOrderId}', payment: '${paymentParam}' }, '*');
                                setTimeout(() => window.close(), 100);
                            } else {
                                window.location.href = targetUrl;
                            }
                        } catch (err) {
                            window.location.href = targetUrl;
                        }
                    }

                    // Auto-trigger completion immediately to avoid duplicate screens
                    closePopupAndRedirect();
                </script>
            </body>
            </html>
          `);
      } catch (e) {
        console.error("Error in return handler", e);

        let rProtocol = req.headers["x-forwarded-proto"] || req.protocol;
        let rHost = req.headers["x-forwarded-host"] || req.get("host");
        let fallbackBaseUrl = req.get("origin") || rProtocol + "://" + rHost;
        if (!fallbackBaseUrl || fallbackBaseUrl.includes("undefined"))
          fallbackBaseUrl = "https://alturathkw.shop";
        // Strip HTML/JS breakout characters from the request-controlled base URL
        // before it is interpolated into the redirect HTML below.
        fallbackBaseUrl = String(fallbackBaseUrl).replace(/[<>"'`\\\s]/g, "");
        let trackFallback = `${fallbackBaseUrl}/track`;
        const possibleOrderId =
          req.params.orderId ||
          req.query.order_id ||
          req.body?.order_id ||
          req.body?.reference?.id;
        if (possibleOrderId) {
          const cleanId =
            (typeof possibleOrderId === "string"
              ? possibleOrderId.split("?")[0]
              : String(possibleOrderId)
            ).replace(/[^A-Za-z0-9_-]/g, "");
          trackFallback += `?order_id=${cleanId}`;
          res.type("html")
            .send(`${PAYMENT_RETURN_SHELL}<script>
                  try {
                      localStorage.setItem("track_order_id", "${cleanId}");
                      localStorage.setItem("track_status", "failed");
                  } catch(e) {}
                  window.location.href="${trackFallback}";
              </script></body></html>`);
        } else {
          res
            .type("html")
            .send(
              `${PAYMENT_RETURN_SHELL}<script>window.location.href="${trackFallback}";</script></body></html>`,
            );
        }
      }
    },
  );

  // Search Orders by Phone
  app.get("/api/search-order/:phone", async (req, res) => {
    const { phone } = req.params;
    if (!phone) {
      return res.status(400).json({ error: "Phone number is required." });
    }

    try {
      const cleanQueryPhone = cleanPhone(phone);
      // Same guard as /api/customers: a phone with no digits would match every
      // order saved without a phone.
      if (cleanQueryPhone.length !== 8) return res.json([]);
      const d = await getAppDataRef();
      const appData = d.data() || {};

      const allOrders = appData.orders || [];

      // Filter by phone
      const matchedOrders = allOrders.filter(
        (order: any) =>
          cleanPhone(order.customerPhone || order.phone) === cleanQueryPhone,
      );

      // Sort by date descending
      matchedOrders.sort((a: any, b: any) => {
        const dateA = new Date(a.createdAt || a.date || 0).getTime();
        const dateB = new Date(b.createdAt || b.date || 0).getTime();
        return dateB - dateA;
      });

      res.json(matchedOrders.slice(0, 10));
    } catch (error) {
      console.error("Error searching orders:", error);
      res.status(500).json({ error: "Failed to search orders" });
    }
  });

  // Legacy endpoints for UI compatibility
  app.get("/api/admin/orders", async (req, res) => {
    const d = await getAppDataRef();
    const data = d.data() || {};
    res.json(data.orders || []);
  });

  app.get("/api/admin/invoices", async (req, res) => {
    const d = await getAppDataRef();
    const data = d.data() || {};
    res.json(data.invoices || []);
  });

  app.patch("/api/admin/orders/:id/pay", async (req, res) => {
    const { id } = req.params;
    try {
      let resultData = null;
      await updateAppDataAtomically((current) => {
        const orders = [...(current.orders || [])];
        const invoices = [...(current.invoices || [])];

        const orderIdx = orders.findIndex((o: any) => o.id === id);
        if (orderIdx === -1) return null;

        const orderData = orders[orderIdx];
        const invoiceData = {
          ...orderData,
          id: orderData.id,
          invoiceId: orderData.id,
          paymentStatus: "paid",
          status: "تم الدفع بنجاح",
          completedAt: new Date().toISOString(),
        };

        const existingInvoiceIdx = invoices.findIndex((inv: any) => String(inv.id).toUpperCase() === String(invoiceData.id).toUpperCase());
        if (existingInvoiceIdx !== -1) {
          invoices[existingInvoiceIdx] = { ...invoices[existingInvoiceIdx], ...invoiceData };
        } else {
          invoices.push(invoiceData);
        }
        orders.splice(orderIdx, 1);
        resultData = invoiceData;
        return { orders, invoices };
      });

      if (!resultData) {
        return res.status(404).json({ error: "Order not found" });
      }

      res.json({
        message: "Order moved to invoices successfully",
        invoiceData: resultData,
      });
    } catch (e) {
      res.status(500).json({ error: "Failed to mark as paid" });
    }
  });

  app.patch("/api/admin/orders/:id/cancel", async (req, res) => {
    const { id } = req.params;
    try {
      const ok = await updateAppDataAtomically((current: any) => {
        const orders = Array.isArray(current.orders) ? [...current.orders] : [];
        const idx = orders.findIndex((o: any) => String(o.id) === String(id));
        if (idx !== -1) {
          orders[idx] = { ...orders[idx], status: "ملغي", paymentStatus: "failed" };
        }
        return { orders };
      });
      if (ok) {
        res.json({ message: "Order cancelled successfully" });
      } else {
        res.status(404).json({ error: "Order not found" });
      }
    } catch (e) {
      res.status(500).json({ error: "Failed to cancel order" });
    }
  });

  // Fix free delivery logic to actually update the database in both lists!
  app.patch("/api/admin/orders/:id/free-delivery", async (req, res) => {
    const { id } = req.params;
    try {
      const docRef = doc(db, "appData", "shared_company_data");
      const d = await getAppDataRef();
      const appData = d.data() || {};

      let orders = appData.orders || [];
      let invoices = appData.invoices || [];

      let found = false;

      const updateToFree = (item: any) => {
        // ALWAYS force recalculation for free delivery to fix bad state total
        const itemsTotal = (item.items || []).reduce((sum: number, i: any) => {
          const extrasTotal = (i.selectedExtras || i.extras || []).reduce(
            (eSum: number, e: any) => eSum + (Number(e.price) || 0),
            0,
          );
          return (
            sum +
            (Number(i.price) || 0) * (Number(i.quantity) || 1) +
            extrasTotal
          );
        }, 0);

        return {
          ...item,
          deliveryFee: 0,
          isFreeDelivery: true,
          deliveryType: "free",
          total: itemsTotal,
        };
      };

      const oIdx = orders.findIndex((o: any) => o.id === id);
      if (oIdx !== -1) {
        orders[oIdx] = updateToFree(orders[oIdx]);
        found = true;
      }

      const iIdx = invoices.findIndex((i: any) => i.id === id);
      if (iIdx !== -1) {
        invoices[iIdx] = updateToFree(invoices[iIdx]);
        found = true;
      }

      if (!found) {
        return res.status(404).json({ error: "Order/Invoice not found" });
      }

      await updateAppData({ orders, invoices });

      res.json({ message: "Delivery fee removed successfully" });
    } catch (e) {
      console.error("Error in free-delivery PATCH:", e);
      res.status(500).json({ error: "Failed to update delivery fee" });
    }
  });

  // Admin: Promo Codes
  app.get("/api/admin/promocodes", async (req, res) => {
    try {
      const d = await getAppDataRef();
      if (!d.exists()) return res.json([]);
      res.json(d.data().promocodes || []);
    } catch (e) {
      res.status(500).json({ error: "Failed to fetch promocodes" });
    }
  });

  app.post("/api/admin/promocodes", async (req, res) => {
    const { code, type, value, isActive } = req.body;
    if (!code || !type || value === undefined)
      return res.status(400).json({ error: "Missing fields" });

    try {
      const docRef = doc(db, "appData", "shared_company_data");
      const d = await getAppDataRef();
      let promocodes = d.exists() ? d.data().promocodes || [] : [];

      const newPromo = {
        code: code.toUpperCase().trim(),
        type,
        value: Number(value),
        discountValue: Number(value),
        isActive: isActive !== undefined ? isActive : true,
      };

      // Check if exists
      const existingIdx = promocodes.findIndex(
        (p: any) => p.code === newPromo.code,
      );
      if (existingIdx > -1) {
        promocodes[existingIdx] = newPromo;
      } else {
        promocodes.push(newPromo);
      }

      await updateAppData({ promocodes });
      res.json({ success: true, promo: newPromo });
    } catch (e) {
      res.status(500).json({ error: "Failed to save promocode" });
    }
  });

  app.delete("/api/admin/promocodes/:code", async (req, res) => {
    const { code } = req.params;
    try {
      const docRef = doc(db, "appData", "shared_company_data");
      const d = await getAppDataRef();
      if (!d.exists()) return res.status(404).json({ error: "Not found" });

      let promocodes = d.data().promocodes || [];
      promocodes = promocodes.filter(
        (p: any) => p.code !== code.toUpperCase().trim(),
      );

      await updateAppData({ promocodes });
      res.json({ success: true });
    } catch (e) {
      res.status(500).json({ error: "Failed to delete promocode" });
    }
  });

  app.get("/api/debug-collections", adminRateLimit, adminAuthOnly, async (req, res) => {
    try {
      const q = await getDocs(collection(db, "appData"));
      const docs = q.docs.map(d => ({ id: d.id, data: d.data() }));
      res.json(docs);
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  app.get("/api/debug-docs", adminRateLimit, adminAuthOnly, async (req, res) => {
    try {
      const data = await getAppData();
      res.json(data);
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  app.get("/api/debug-search", adminRateLimit, adminAuthOnly, async (req, res) => {
    try {
      const d = await getAppDataRef();
      const data = d.data() || {};
      const results = [];
      const searchObj = (obj, path) => {
        if (!obj) return;
        
        // Search keys
        if (typeof obj === "object" && !Array.isArray(obj)) {
          for (const key in obj) {
            if (key.toLowerCase().includes("tier") || key.toLowerCase().includes("level")) {
               results.push({ path: path + "." + key, type: "key", value: obj[key] });
            }
          }
        }

        if (typeof obj === "object") {
          for (const key in obj) {
            searchObj(obj[key], path ? `${path}.${key}` : key);
          }
        }
      };
      searchObj(data, "");
      res.json(results);
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  app.get("/api/debug-squads", adminRateLimit, adminAuthOnly, async (req, res) => {
    try {
      const d = await getAppDataRef();
      const data = d.data() || {};
      const sqs = (data.squads || []).map(s => ({
        id: s.id,
        name: s.name,
        tier: s.tier,
      }));
      res.json(sqs);
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  app.get("/api/debug-loyalty", adminRateLimit, adminAuthOnly, async (req, res) => {
    try {
      const d = await getAppDataRef();
      const data = d.data() || {};
      res.json(data.loyaltySettings || { message: "No loyalty settings" });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  app.get("/api/debug", adminRateLimit, adminAuthOnly, async (req, res) => {
    try {
      const d = await getAppDataRef();
      const data = d.data() || {};
      res.json({
        databaseSource: "Firebase Firestore",
        documentPath: "appData/shared_company_data",
        customersCount: (data.customers || []).length,
        productsCount: (data.products || []).length,
        zonesCount: (data.zones || []).length,
        ordersCount: (data.orders || []).length,
        invoicesCount: (data.invoices || []).length,
        settings: data.settings || {},
        allKeys: Object.keys(data),
      });
    } catch (error) {
      res.status(500).json({ error: "Failed to fetch debug data" });
    }
  });

  // Viral Split Payment Meta Tags (WhatsApp/iMessage)
  app.get("/split/:id", async (req, res, next) => {
    // Detect if it's a social crawler or bot
    const ua = req.headers["user-agent"] || "";
    const isBot =
      /WhatsApp|facebookexternalhit|WhatsApp|Twitterbot|LinkedInBot|Pinterest|Slackbot|TelegramBot/i.test(
        ua,
      );

    if (isBot) {
      try {
        // Sanitize the request-controlled id before it is interpolated into
        // the crawler HTML below (og:url + redirect script). Order IDs are
        // alphanumerics + dashes, so legitimate lookups are unaffected.
        const id = String(req.params.id || "").replace(/[^A-Za-z0-9_-]/g, "");
        const d = await getAppDataRef();
        const data = d.data() || {};
        const orders = data.orders || [];
        const order = orders.find((o: any) => o.id === id);

        if (order) {
          const title = "قطية عشا بمطبخ التراث! 🍽️";
          const desc = `عشانا بـ ${order.total.toFixed(3)} د.ك.. قط قطيتك بالرابط والحق على الأكل! 🥘`;
          // Branded 1200x630 social card served from the site root (public/),
          // absolute URL so crawlers (WhatsApp/Twitter/…) can fetch it.
          const origin = "https://alturathkw.shop";
          const image = `${origin}/og-order-v8.jpg`;
          const pageUrl = `${origin}/split/${id}`;

          return res.send(`
              <!DOCTYPE html>
              <html dir="rtl" lang="ar">
              <head>
                <meta charset="utf-8">
                <title>${title}</title>
                <meta name="description" content="${desc}">
                <meta property="og:site_name" content="شركة مطبخ التراث الكويتي">
                <meta property="og:title" content="${title}">
                <meta property="og:description" content="${desc}">
                <meta property="og:url" content="${pageUrl}">
                <meta property="og:image" content="${image}">
                <meta property="og:image:secure_url" content="${image}">
                <meta property="og:image:type" content="image/jpeg">
                <meta property="og:image:width" content="1200">
                <meta property="og:image:height" content="630">
                <meta property="og:type" content="website">
                <meta name="twitter:card" content="summary_large_image">
                <meta name="twitter:title" content="${title}">
                <meta name="twitter:description" content="${desc}">
                <meta name="twitter:image" content="${image}">
              </head>
              <body>
                <h1>جاري تحويلك...</h1>
                <script>window.location.href = "/split/${id}";</script>
              </body>
              </html>
            `);
        }
      } catch (e) {
        console.error("[META ERROR]", e);
      }
    }
    next(); // Pass to Vite/React if not a bot or order not found
  });

  const isTest = process.env.NODE_ENV === "test" || process.env.VITEST === "true";

  // An /api path no route above answers is a 404. Without this it fell through to the
  // SPA fallback, which has no index.html in the Cloud Run image, and came back as a 500.
  app.all("/api/*", (_req, res) => {
    res.status(404).json({ error: "Not found" });
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production" && !isTest) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else if (!isTest) {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath, {
      index: false,
      setHeaders(res, filePath) {
        // الغلاف وعامل الخدمة وبصمة البناء لا تُخزَّن؛ الأصول المبصومة بهاش للأبد.
        if (filePath.endsWith(".html") || filePath.endsWith("sw.js") || filePath.endsWith("build-id.json")) {
          res.setHeader("Cache-Control", "no-cache, must-revalidate");
        } else if (/[-.][A-Za-z0-9_-]{8,}\.[a-z0-9]+$/i.test(filePath)) {
          res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
        }
      },
    }));
    // الواجهة تُخدم من Firebase Hosting، وصورة Cloud Run لا تحوي dist (انظر .dockerignore).
    // من يفتح رابط run.app مباشرة (زواحف غالباً) يأخذ 404 بدل 500 «ENOENT index.html».
    const hasFrontend = fs.existsSync(path.join(distPath, "index.html"));
    app.get("*", (req, res) => {
      if (!hasFrontend) return res.status(404).type("text/plain").send("Not found");
      res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
      res.setHeader("Pragma", "no-cache");
      res.setHeader("Expires", "0");
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  // Global Error Handler to guarantee JSON response
  app.use((err: any, req: any, res: any, next: any) => {
    console.error("Global Express Error:", err);
    // Body-parser errors (too large / bad JSON) are client errors, not 500s.
    if (err?.type === "entity.too.large") {
      return res.status(413).json({ error: "حجم الطلب كبير جداً. حدّث الصفحة وجرّب مرة ثانية." });
    }
    if (err?.type === "entity.parse.failed") {
      return res.status(400).json({ error: "بيانات الطلب غير صالحة. حدّث الصفحة وجرّب مرة ثانية." });
    }
    // Avoid leaking internal error details (which can expose stack/impl info)
    // to clients in production; keep them in dev for debugging.
    const body: { error: string; details?: string } = { error: "Internal Server Error" };
    if (process.env.NODE_ENV !== "production") {
      body.details = err?.message;
    }
    res.status(500).json(body);
  });

  if (!isTest) {
    app.listen(PORT, "0.0.0.0", () => {
      console.log(`Server running on port ${PORT}`);

      // Background task to timeout expired split payments automatically
      setInterval(async () => {
        try {
          const d = await getAppDataRef();
          const appData = d.data() || {};
          const allOrders = appData.orders || [];
          const now = Date.now();
          const TIMEOUT = 120 * 60 * 1000;
          let expiredIds: string[] = [];

          allOrders.forEach((o: any) => {
            if (o.status === "قيد تجميع القطية" && o.createdAt) {
              const created = new Date(o.createdAt).getTime();
              if (now - created > TIMEOUT) {
                expiredIds.push(o.id);
              }
            }
          });

          if (expiredIds.length > 0) {
            console.log(`[SPLIT_BG] Expired: ${expiredIds.join(", ")}`);
            await updateAppDataAtomically((current) => {
              const updatedOrders = (current.orders || []).map((o: any) => {
                if (expiredIds.includes(o.id) && o.status === "قيد تجميع القطية") {
                   return { ...o, status: "ملغي - انتهى وقت القطية" };
                }
                return o;
              });
              return { orders: updatedOrders };
            });
          }
        } catch (err) {
          console.error("[SPLIT] Background task error:", err);
        }
      }, 60 * 1000);
    });
  }
}

if (process.env.NODE_ENV !== "test" && process.env.VITEST !== "true") {
  startServer();
}
