// Service worker: lets the POS open and run with no network.
// - pages (/, /s/{shop}/...): network first, fall back to the cached app shell
// - hashed build assets & fonts: cache first (their URLs change on every deploy)
// - /files/* (logos, menu images): stale-while-revalidate
// - /api/*: never cached here; the app keeps its own data cache and sale queue
const VERSION = "v1";
const SHELL = `shell-${VERSION}`;
const ASSETS = `assets-${VERSION}`;

/** Caches the app shell and every /assets/ file it references, so the first visit is enough. */
async function precache() {
  const res = await fetch(new Request("/", { cache: "reload" }));
  if (!res.ok) return;
  const html = await res.clone().text();
  await (await caches.open(SHELL)).put("/", res);
  const assets = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]);
  if (assets.length) await (await caches.open(ASSETS)).addAll(assets);
}

self.addEventListener("install", (event) => {
  event.waitUntil(precache());
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== SHELL && k !== ASSETS).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

async function networkFirstShell(request) {
  const cache = await caches.open(SHELL);
  try {
    const res = await fetch(request);
    // every route serves the same index.html, so one cached copy covers all of them;
    // after a deploy, fetch the new build's assets right away too
    if (res.ok) {
      cache.put("/", res.clone());
      res
        .clone()
        .text()
        .then((html) => {
          const assets = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]);
          if (!assets.length) return;
          return caches.open(ASSETS).then(async (c) => {
            await Promise.all(assets.map((a) => c.match(a).then((hit) => hit ?? c.add(a))));
            // drop previous builds' files (fonts and /files/ entries are kept)
            for (const req of await c.keys()) {
              const p = new URL(req.url).pathname;
              if (p.startsWith("/assets/") && !assets.includes(p)) await c.delete(req);
            }
          });
        })
        .catch(() => {});
    }
    return res;
  } catch {
    return (await cache.match("/")) ?? Response.error();
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(ASSETS);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok || res.type === "opaque") cache.put(request, res.clone());
  return res;
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(ASSETS);
  const hit = await cache.match(request);
  const update = fetch(request)
    .then((res) => {
      if (res.ok) cache.put(request, res.clone());
      return res;
    })
    .catch(() => hit ?? Response.error());
  return hit ?? update;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);

  if (url.origin === self.location.origin) {
    if (url.pathname.startsWith("/api/")) return;
    if (request.mode === "navigate") return event.respondWith(networkFirstShell(request));
    if (url.pathname.startsWith("/assets/")) return event.respondWith(cacheFirst(request));
    if (url.pathname.startsWith("/files/")) return event.respondWith(staleWhileRevalidate(request));
    return;
  }
  if (url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com") {
    event.respondWith(cacheFirst(request));
  }
});
