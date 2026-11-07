/* Service worker for the installable web app.
 *
 * Privacy rules (do not loosen):
 *  - Only same-origin GET requests are ever handled. Convex (websocket + HTTP
 *    on *.convex.cloud) and every image or attachment on *.convex.site is
 *    another origin, so it always goes straight to the network.
 *  - Page HTML is never cached: pages render private data for signed-in
 *    members. Offline, page loads fall back to the static /offline page.
 *  - /_next/image (profile photo proxy), /admin, /tg (Telegram Mini App) and
 *    /api are never intercepted.
 *  - Only hashed build assets, app icons and the offline page are cached.
 */
// /sw-version.js sets self.__APP_VERSION per build. Browsers byte-compare imported
// scripts on update checks, so every deploy installs a new worker (update toast).
try {
  importScripts("/sw-version.js");
} catch {
  // offline during an update check: keep the current version
}
const VERSION = self.__APP_VERSION || "dev";
const STATIC_CACHE = `hh-static-${VERSION}`;
const SHELL_CACHE = `hh-shell-${VERSION}`;
const OFFLINE_URL = "/offline";
const PRECACHE = [OFFLINE_URL, "/icons/icon-192.png", "/icons/icon-512.png", "/icons/maskable-512.png", "/icons/badge-96.png", "/icon.svg"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const shell = await caches.open(SHELL_CACHE);
      await shell.addAll(PRECACHE);
      // Also keep the offline page's own CSS/JS, so it renders styled with no connection.
      const res = await shell.match(OFFLINE_URL);
      const html = res ? await res.text() : "";
      const assets = [...new Set(html.match(/\/_next\/static\/[\w\-./%[\]()]+?\.(?:js|css|woff2)/g) || [])];
      const stat = await caches.open(STATIC_CACHE);
      await Promise.all(assets.map((a) => stat.add(a).catch(() => {})));
    })(),
  );
  // A new version waits until the page asks it to take over (update toast).
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keep = new Set([STATIC_CACHE, SHELL_CACHE]);
      for (const key of await caches.keys()) if (!keep.has(key)) await caches.delete(key);
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") self.skipWaiting();
});

const BYPASS = [/^\/_next\/image/, /^\/admin(\/|$)/, /^\/tg(\/|$)/, /^\/api(\/|$)/, /^\/sw\.js$/];

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (BYPASS.some((re) => re.test(url.pathname))) return;

  if (req.mode === "navigate") {
    event.respondWith(fetch(req).catch(async () => (await caches.match(OFFLINE_URL)) || Response.error()));
    return;
  }
  // Content-hashed build output: safe to keep forever.
  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(cacheFirst(req, STATIC_CACHE));
    return;
  }
  if (url.pathname.startsWith("/icons/") || url.pathname === "/icon.svg") {
    event.respondWith(staleWhileRevalidate(req, SHELL_CACHE));
  }
});

async function cacheFirst(req, name) {
  const cache = await caches.open(name);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok && res.type === "basic") cache.put(req, res.clone());
  return res;
}

async function staleWhileRevalidate(req, name) {
  const cache = await caches.open(name);
  const hit = await cache.match(req);
  const update = fetch(req)
    .then((res) => {
      if (res.ok && res.type === "basic") cache.put(req, res.clone());
      return res;
    })
    .catch(() => hit);
  return hit || update;
}

// ---------- Web Push ----------
// Payloads are generic by design (no message text): { title, body, url, tag }.

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  const title = typeof data.title === "string" ? data.title.slice(0, 80) : "New notification";
  const body = typeof data.body === "string" ? data.body.slice(0, 160) : "";
  const url = typeof data.url === "string" && data.url.startsWith("/") && !data.url.startsWith("//") ? data.url : "/dashboard";
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      tag: typeof data.tag === "string" ? data.tag : undefined,
      icon: "/icons/icon-192.png",
      badge: "/icons/badge-96.png",
      data: { url },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const raw = event.notification.data && event.notification.data.url;
  const path = typeof raw === "string" && raw.startsWith("/") && !raw.startsWith("//") ? raw : "/dashboard";
  const target = new URL(path, self.location.origin).href;
  event.waitUntil(
    (async () => {
      const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const w of wins) {
        if (new URL(w.url).origin === self.location.origin && "focus" in w) {
          await w.focus();
          if ("navigate" in w) return w.navigate(target);
          return;
        }
      }
      return self.clients.openWindow(target);
    })(),
  );
});
