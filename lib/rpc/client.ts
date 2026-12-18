"use client";

import { convexToJson, ConvexError, jsonToConvex, type JSONValue, type Value } from "convex/values";

/**
 * Browser side of /api/rpc and /api/auth: calls backend functions, caches
 * query results, and refreshes them after every mutation or action, when the
 * tab regains focus, and once a minute while it is visible. Queries asked for
 * in the same tick go out as one batched request.
 */

const TOKEN_KEY = "mh_session";
const POLL_MS = 60_000;

type Listener = () => void;

type Entry = {
  path: string;
  args: Record<string, unknown>;
  value: unknown;
  error: unknown;
  loaded: boolean;
  refs: number;
  /** Bumped on every change; the snapshot hooks compare. */
  version: number;
  listeners: Set<Listener>;
  inflight: boolean;
};

const entries = new Map<string, Entry>();
let pending = new Set<string>();
let flushTimer: ReturnType<typeof setTimeout> | null = null;

// Auth state.
type AuthState = { token: string | null; ready: boolean };
let auth: AuthState = { token: null, ready: false };
const authListeners = new Set<Listener>();

function setAuth(next: AuthState) {
  auth = next;
  for (const l of authListeners) l();
}

export function getAuthState() {
  return auth;
}

export function subscribeAuth(l: Listener) {
  authListeners.add(l);
  return () => authListeners.delete(l);
}

export function queryKey(path: string, args: Record<string, unknown>) {
  return `${path}|${JSON.stringify(convexToJson(args as Value))}`;
}

function notify(e: Entry) {
  e.version++;
  for (const l of e.listeners) l();
}

export function getEntry(path: string, args: Record<string, unknown>): Entry {
  const key = queryKey(path, args);
  let e = entries.get(key);
  if (!e) {
    e = { path, args, value: undefined, error: undefined, loaded: false, refs: 0, version: 0, listeners: new Set(), inflight: false };
    entries.set(key, e);
  }
  return e;
}

export function subscribeEntry(path: string, args: Record<string, unknown>, l: Listener) {
  const key = queryKey(path, args);
  const e = getEntry(path, args);
  e.listeners.add(l);
  e.refs++;
  if (!e.loaded && !e.inflight) request(key);
  return () => {
    e.listeners.delete(l);
    e.refs--;
  };
}

function request(key: string) {
  pending.add(key);
  if (!flushTimer) flushTimer = setTimeout(flush, 0);
}

function headers(): Record<string, string> {
  const h: Record<string, string> = { "Content-Type": "application/json", "x-rpc": "1" };
  if (auth.token) h.Authorization = `Bearer ${auth.token}`;
  return h;
}

type WireResult = { ok: true; value: unknown } | { ok: false; error: { message: string; data?: unknown } };

function toError(err: { message: string; data?: unknown }) {
  return err.data !== undefined ? new ConvexError(jsonToConvex(err.data as JSONValue)) : new Error(err.message);
}

/** The server says the token is no longer valid: sign out locally. */
function checkSignedIn(sentToken: string | null, signedIn: boolean) {
  if (sentToken && !signedIn && auth.token === sentToken) {
    storeToken(null);
    invalidateAll(true);
  }
}

async function flush() {
  flushTimer = null;
  const keys = [...pending];
  pending = new Set();
  const batch = keys.map((k) => entries.get(k)).filter((e): e is Entry => !!e);
  if (!batch.length) return;
  for (const e of batch) e.inflight = true;
  const sentToken = auth.token;
  try {
    const res = await fetch("/api/rpc", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ batch: batch.map((e) => ({ path: e.path, args: convexToJson(e.args as Value) })) }),
    });
    if (!res.ok) throw new Error(`Request failed (${res.status})`);
    const body = (await res.json()) as { batch: WireResult[]; signedIn: boolean };
    // A response for a token that has since changed is stale; the change already asked again.
    if (sentToken !== auth.token) return;
    body.batch.forEach((r, i) => {
      const e = batch[i];
      if (r.ok) {
        e.value = jsonToConvex(r.value as JSONValue);
        e.error = undefined;
      } else {
        e.error = toError(r.error);
      }
      e.loaded = true;
      notify(e);
    });
    checkSignedIn(sentToken, body.signedIn);
  } catch (err) {
    // Network trouble: keep showing what we had; a first load shows the error.
    for (const e of batch) {
      if (!e.loaded) {
        e.error = err;
        e.loaded = true;
        notify(e);
      }
    }
  } finally {
    for (const e of batch) e.inflight = false;
  }
}

/** Refetches every query on screen. With `reset`, cached results are dropped first (the user changed). */
export function invalidateAll(reset = false) {
  for (const [key, e] of entries) {
    if (reset) {
      e.value = undefined;
      e.error = undefined;
      e.loaded = false;
      notify(e);
    }
    if (e.refs > 0) request(key);
    else if (reset) entries.delete(key);
  }
}

export async function call(path: string, args: Record<string, unknown>, kind: "mutation" | "action"): Promise<unknown> {
  const sentToken = auth.token;
  const res = await fetch("/api/rpc", {
    method: "POST",
    headers: headers(),
    body: JSON.stringify({ path, args: convexToJson(args as Value), kind }),
  });
  if (!res.ok) throw new Error(`Request failed (${res.status})`);
  const body = (await res.json()) as WireResult & { signedIn: boolean };
  checkSignedIn(sentToken, body.signedIn);
  invalidateAll();
  if (!body.ok) throw toError(body.error);
  return jsonToConvex(body.value as JSONValue);
}

/** Local view of a cached query, for optimistic updates. */
export const optimisticStore = {
  getQuery(path: string, args: Record<string, unknown>) {
    const e = entries.get(queryKey(path, args));
    return e?.loaded && !e.error ? e.value : undefined;
  },
  setQuery(path: string, args: Record<string, unknown>, value: unknown) {
    const e = getEntry(path, args);
    e.value = value;
    e.error = undefined;
    e.loaded = true;
    notify(e);
  },
};

// Tokens.

function storeToken(token: string | null) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // Storage blocked (private mode): the session lasts for this page only.
  }
  setAuth({ token, ready: true });
}

export async function authRequest(body: Record<string, unknown>): Promise<{ token?: string | null }> {
  const res = await fetch("/api/auth", { method: "POST", headers: headers(), body: JSON.stringify(body) });
  if (!res.ok) throw new Error(`Request failed (${res.status})`);
  const out = (await res.json()) as { ok: boolean; token?: string | null; error?: { message: string; data?: unknown } };
  if (!out.ok) throw toError(out.error ?? { message: "Something went wrong." });
  return out;
}

export async function signIn(provider: string, params: Record<string, unknown> | FormData) {
  const p = params instanceof FormData ? Object.fromEntries([...params.entries()].map(([k, v]) => [k, String(v)])) : params;
  const { token } = await authRequest({ action: "signIn", provider, params: p });
  if (token) {
    storeToken(token);
    invalidateAll(true);
  }
  return { signingIn: !!token };
}

export async function signOut() {
  try {
    await authRequest({ action: "signOut" });
  } finally {
    storeToken(null);
    invalidateAll(true);
  }
}

// Start-up: read the saved token, and refresh on focus and on a timer.
if (typeof window !== "undefined") {
  let token: string | null = null;
  try {
    token = localStorage.getItem(TOKEN_KEY);
  } catch {
    token = null;
  }
  auth = { token, ready: true };

  const refresh = () => {
    if (document.visibilityState === "visible") invalidateAll();
  };
  window.addEventListener("focus", refresh);
  document.addEventListener("visibilitychange", refresh);
  setInterval(refresh, POLL_MS);
  // Signing in or out in another tab.
  window.addEventListener("storage", (e) => {
    if (e.key !== TOKEN_KEY) return;
    setAuth({ token: e.newValue, ready: true });
    invalidateAll(true);
  });
}
