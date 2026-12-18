"use client";

import { getFunctionName, type FunctionArgs, type FunctionReference, type FunctionReturnType } from "convex/server";
import type { PaginatedQueryArgs, PaginatedQueryReference, UsePaginatedQueryReturnType } from "convex/react";
import { useCallback, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  call,
  getAuthState,
  getEntry,
  optimisticStore,
  queryKey,
  signIn,
  signOut,
  subscribeAuth,
  subscribeEntry,
} from "./client";

/**
 * Drop-in replacements for the convex/react hooks this app uses, backed by
 * lib/rpc/client.ts. Same signatures: `useQuery(api.x.y, args | "skip")`
 * returns undefined while loading and throws the function's error, and
 * `useMutation(api.x.y)` returns an async function.
 */

type AnyArgs = Record<string, unknown>;

const SERVER_AUTH = { token: null, ready: false };

export function useConvexAuth() {
  const state = useSyncExternalStore(subscribeAuth, getAuthState, () => SERVER_AUTH);
  return { isLoading: !state.ready, isAuthenticated: state.ready && !!state.token };
}

export function useAuthActions() {
  return useMemo(() => ({ signIn, signOut }), []);
}

function useEntry(path: string | null, args: AnyArgs | null) {
  const key = path && args ? queryKey(path, args) : null;
  const argsRef = useRef(args);
  argsRef.current = args;
  const subscribe = useCallback(
    (l: () => void) => (key && path ? subscribeEntry(path, argsRef.current!, l) : () => {}),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key],
  );
  const snapshot = useCallback(() => {
    if (!key || !path) return null;
    const e = getEntry(path, argsRef.current!);
    return e.loaded ? e : null;
  }, [key, path]);
  const entry = useSyncExternalStore(subscribe, snapshot, () => null);
  // Re-render when the entry changes even though the object is the same.
  useSyncExternalStore(subscribe, () => (entry ? entry.version : -1), () => -1);
  return entry;
}

export function useQuery<Q extends FunctionReference<"query">>(query: Q, args?: FunctionArgs<Q> | "skip"): FunctionReturnType<Q> | undefined {
  const skip = args === "skip";
  const entry = useEntry(skip ? null : getFunctionName(query), skip ? null : ((args ?? {}) as AnyArgs));
  if (!entry) return undefined;
  if (entry.error) throw entry.error;
  return entry.value as FunctionReturnType<Q>;
}

type OptimisticStore = {
  getQuery<Q extends FunctionReference<"query">>(query: Q, args: FunctionArgs<Q>): FunctionReturnType<Q> | undefined;
  setQuery<Q extends FunctionReference<"query">>(query: Q, args: FunctionArgs<Q>, value: FunctionReturnType<Q> | undefined): void;
};

type ReactMutation<M extends FunctionReference<"mutation">> = ((args?: FunctionArgs<M>) => Promise<FunctionReturnType<M>>) & {
  withOptimisticUpdate(update: (store: OptimisticStore, args: FunctionArgs<M>) => void): ReactMutation<M>;
};

const store: OptimisticStore = {
  getQuery: (q, a) => optimisticStore.getQuery(getFunctionName(q), (a ?? {}) as AnyArgs) as never,
  setQuery: (q, a, v) => optimisticStore.setQuery(getFunctionName(q), (a ?? {}) as AnyArgs, v),
};

function makeMutation<M extends FunctionReference<"mutation">>(path: string, update?: (s: OptimisticStore, a: FunctionArgs<M>) => void): ReactMutation<M> {
  const fn = (async (args?: FunctionArgs<M>) => {
    const a = (args ?? {}) as FunctionArgs<M>;
    if (update) update(store, a);
    return (await call(path, a as AnyArgs, "mutation")) as FunctionReturnType<M>;
  }) as ReactMutation<M>;
  fn.withOptimisticUpdate = (u) => makeMutation<M>(path, u);
  return fn;
}

export function useMutation<M extends FunctionReference<"mutation">>(mutation: M): ReactMutation<M> {
  const path = getFunctionName(mutation);
  return useMemo(() => makeMutation<M>(path), [path]);
}

export function useAction<A extends FunctionReference<"action">>(action: A): (args?: FunctionArgs<A>) => Promise<FunctionReturnType<A>> {
  const path = getFunctionName(action);
  return useCallback(async (args?: FunctionArgs<A>) => (await call(path, (args ?? {}) as AnyArgs, "action")) as FunctionReturnType<A>, [path]);
}

type Page = { numItems: number; cursor: string | null };
type PageResult = { page: unknown[]; isDone: boolean; continueCursor: string };

function usePages(path: string | null, base: AnyArgs | null, pages: Page[]) {
  const keys = path && base ? pages.map((p) => queryKey(path, { ...base, paginationOpts: p })) : [];
  const joined = keys.join("\n");
  const ref = useRef({ path, base, pages });
  ref.current = { path, base, pages };
  const subscribe = useCallback(
    (l: () => void) => {
      const { path: p, base: b, pages: ps } = ref.current;
      if (!p || !b) return () => {};
      const subs = ps.map((pg) => subscribeEntry(p, { ...b, paginationOpts: pg }, l));
      return () => subs.forEach((u) => u());
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [joined],
  );
  const version = useCallback(() => {
    const { path: p, base: b, pages: ps } = ref.current;
    if (!p || !b) return "";
    return ps.map((pg) => { const e = getEntry(p, { ...b, paginationOpts: pg }); return `${e.loaded}:${e.version}`; }).join(",");
  }, []);
  useSyncExternalStore(subscribe, version, () => "");
  if (!path || !base) return [];
  return pages.map((pg) => getEntry(path, { ...base, paginationOpts: pg }));
}

export function usePaginatedQuery<Q extends PaginatedQueryReference>(
  query: Q,
  args: PaginatedQueryArgs<Q> | "skip",
  options: { initialNumItems: number },
): UsePaginatedQueryReturnType<Q> {
  const skip = args === "skip";
  const path = skip ? null : getFunctionName(query);
  const base = skip ? null : (args as AnyArgs);
  const baseKey = path && base ? queryKey(path, base) : "skip";
  const [state, setState] = useState<{ baseKey: string; pages: Page[] }>({ baseKey, pages: [{ numItems: options.initialNumItems, cursor: null }] });
  const pages = state.baseKey === baseKey ? state.pages : [{ numItems: options.initialNumItems, cursor: null }];
  if (state.baseKey !== baseKey) setState({ baseKey, pages });

  const loaded = usePages(path, base, pages);
  const results: unknown[] = [];
  const seen = new Set<unknown>();
  let status: UsePaginatedQueryReturnType<Q>["status"] = "LoadingFirstPage";
  let last: PageResult | null = null;
  for (let i = 0; i < loaded.length; i++) {
    const e = loaded[i];
    if (!e.loaded) {
      status = i === 0 ? "LoadingFirstPage" : "LoadingMore";
      break;
    }
    if (e.error) throw e.error;
    last = e.value as PageResult;
    for (const item of last.page) {
      const id = (item as { _id?: unknown })?._id;
      if (id !== undefined) {
        if (seen.has(id)) continue;
        seen.add(id);
      }
      results.push(item);
    }
    if (i === loaded.length - 1) status = last.isDone ? "Exhausted" : "CanLoadMore";
  }
  if (skip) status = "LoadingFirstPage";

  const loadMore = useCallback(
    (numItems: number) => {
      if (status !== "CanLoadMore" || !last) return;
      const cursor = last.continueCursor;
      setState((s) => (s.baseKey !== baseKey || s.pages.some((p) => p.cursor === cursor) ? s : { baseKey, pages: [...s.pages, { numItems, cursor }] }));
    },
    [status, last, baseKey],
  );

  return {
    results,
    status,
    isLoading: status === "LoadingFirstPage" || status === "LoadingMore",
    loadMore,
  } as unknown as UsePaginatedQueryReturnType<Q>;
}
