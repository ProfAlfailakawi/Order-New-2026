/**
 * Who may wake the Live Activity dispatch (Eventarc and Cloud Tasks, each with a Google-signed OIDC token), how often
 * it runs, and the «one remote start per device and order» ledger. Pure apart from what is injected.
 */

export type TriggerClaims = { email?: string; email_verified?: boolean; aud?: string | string[] };

export type TriggerAuthOptions = {
  /** The one service account both callers sign with. Empty: nobody is let in. */
  serviceAccount: () => string;
  /** Host names this service answers on; the token's audience must be a URL on one of them. */
  audienceHosts: () => string;
  /** Checks signature, issuer and expiry; throws on a token Google did not sign. */
  verify: (idToken: string) => Promise<TriggerClaims | undefined>;
  /** Answers a refused request: the place for a rate limit, which a verified call never meets. */
  refused?: (req: any, res: any, status: 401 | 403) => unknown;
};

const audienceHost = (aud: string) => {
  try {
    const url = new URL(aud);
    return url.protocol === 'https:' ? url.host.toLowerCase() : '';
  } catch {
    return '';
  }
};

export function triggerClaimsAllowed(claims: TriggerClaims | undefined, serviceAccount: string, hosts: string): boolean {
  if (!claims || !serviceAccount || claims.email_verified !== true || claims.email !== serviceAccount) return false;
  const allowed = new Set(hosts.toLowerCase().split(/[|,\s]+/).filter(Boolean));
  return [claims.aud ?? []].flat().some((aud) => allowed.has(audienceHost(aud)));
}

export function orderLiveTriggerAuth(options: TriggerAuthOptions) {
  return async (req: { headers: { authorization?: string } }, res: { status: (code: number) => { end: () => unknown } }, next: () => void) => {
    const refuse = (status: 401 | 403) => void (options.refused ? options.refused(req, res, status) : res.status(status).end());
    const token = /^Bearer (\S+)$/.exec(req.headers.authorization || '')?.[1];
    if (!token) return refuse(401);
    let claims: TriggerClaims | undefined;
    try { claims = await options.verify(token); } catch { return refuse(401); }
    if (!triggerClaimsAllowed(claims, options.serviceAccount(), options.audienceHosts())) return refuse(403);
    next();
  };
}

/**
 * Runs `run` at most once per `minIntervalMs`. Calls that arrive meanwhile share one later run, so no wake-up is lost;
 * the promise settles with the run that started after the call, and rejects when that run failed.
 */
export function spacedRunner(run: () => Promise<void>, minIntervalMs: number, now: () => number = Date.now,
  wait: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms))) {
  let lastStart = -Infinity;
  let current: Promise<void> = Promise.resolve();
  let queued: Promise<void> | null = null;
  return (): Promise<void> => queued ??= (async () => {
    await current.catch(() => {});
    const gap = lastStart + minIntervalMs - now();
    if (gap > 0) await wait(gap);
    queued = null;
    lastStart = now();
    current = run();
    return current;
  })();
}

export type StartLedger = { id: string; create: (data: Record<string, unknown>) => Promise<unknown>; delete: () => Promise<unknown> };

/**
 * One remote start per device and order, across instances: `create` fails when the entry already exists. A send that
 * did not go out frees the entry so a later event tries again.
 */
export async function startOncePerDevice<R extends { sent: boolean }>(ledger: StartLedger, started: Set<string>,
  entry: Record<string, unknown>, send: () => Promise<R>): Promise<R | null> {
  if (started.has(ledger.id)) return null;
  try {
    await ledger.create(entry);
  } catch (error: any) {
    // 6 = ALREADY_EXISTS. Anything else says nothing about the entry: ask again at the next event.
    if (error?.code === 6) started.add(ledger.id);
    return null;
  }
  let result: R | null = null;
  try {
    result = await send();
  } finally {
    if (!result?.sent) await ledger.delete();
  }
  if (result.sent) {
    if (started.size > 5000) started.clear();
    started.add(ledger.id);
  }
  return result;
}
