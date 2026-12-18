"use client";

import { useMutation, useQuery } from "@/lib/rpc/react";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/convex/_generated/api";
import { currentPushSubscription, pushSupported, subscribeToPush, unsubscribeFromPush } from "@/lib/pwa";

/**
 * Web Push on this device. `available` is false when the browser can't do
 * push, no service worker is installed (development) or the server has no
 * VAPID key configured.
 */
export function usePush() {
  const config = useQuery(api.push.pushConfig, {});
  const save = useMutation(api.push.savePushSubscription);
  const remove = useMutation(api.push.removePushSubscription);
  const [endpoint, setEndpoint] = useState<string | null | undefined>(undefined);
  const [hasWorker, setHasWorker] = useState(false);
  const status = useQuery(api.push.myPushStatus, endpoint ? { endpoint } : "skip");

  useEffect(() => {
    if (!pushSupported()) return setEndpoint(null);
    let alive = true;
    navigator.serviceWorker.getRegistration("/").then((reg) => alive && setHasWorker(!!reg));
    currentPushSubscription().then((s) => alive && setEndpoint(s?.endpoint ?? null));
    return () => {
      alive = false;
    };
  }, []);

  const enable = useCallback(async () => {
    if (!config?.publicKey) throw new Error("Push notifications aren't available yet.");
    const sub = await subscribeToPush(config.publicKey);
    await save(sub);
    setEndpoint(sub.endpoint);
  }, [config?.publicKey, save]);

  const disable = useCallback(async () => {
    const ep = await unsubscribeFromPush();
    if (ep) await remove({ endpoint: ep }).catch(() => {});
    setEndpoint(null);
  }, [remove]);

  return {
    available: pushSupported() && hasWorker && !!config?.publicKey,
    enabled: !!endpoint && !!status?.subscribed,
    loading: endpoint === undefined || config === undefined,
    enable,
    disable,
  };
}

/** Removes this device's push subscription before signing out, so the next account here doesn't get alerts. */
export function useForgetPushDevice() {
  const remove = useMutation(api.push.removePushSubscription);
  return useCallback(async () => {
    try {
      const ep = await unsubscribeFromPush();
      if (ep) await remove({ endpoint: ep });
    } catch {
      // best effort
    }
  }, [remove]);
}
