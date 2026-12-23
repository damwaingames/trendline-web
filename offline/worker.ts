/**
 * Saves every file of one build, so the app opens without a connection. vite.config.ts
 * fills in the files and writes this to dist/sw.js.
 *
 * Be careful here. A mistake stays in people's browsers until this is replaced, and the
 * README says how to turn it off.
 */
const worker = self as unknown as ServiceWorkerGlobalScope;
/** Each file's address and what it has to contain. */
declare const FILES: Record<string, string>;
declare const VERSION: string;

const PREFIX = "trendline-";
const NAME = PREFIX + VERSION;

/** All of them or none, and only ever the ones from this build. */
async function save() {
  const cache = await caches.open(NAME);
  try {
    await Promise.all(
      Object.entries(FILES).map(async ([path, integrity]) => {
        // A file from another build fails this check. The browser tries again later.
        const response = await fetch(path, { cache: "no-cache", integrity });
        if (!response.ok) throw new Error(`${path}: ${response.status}`);
        await cache.put(path, response);
      }),
    );
  } catch (error) {
    await caches.delete(NAME);
    throw error;
  }
}

/**
 * Keeps the version before this one too, as a page that opened with it may still be
 * loading. Browsers list them oldest first.
 */
async function deleteOld() {
  const names = (await caches.keys()).filter((name) => name.startsWith(PREFIX));
  const old = names.slice(0, Math.max(0, names.indexOf(NAME) - 1));
  await Promise.all(old.map((name) => caches.delete(name)));
}

async function find(path: string, request: Request) {
  const options = { ignoreVary: true };
  return (
    (await caches.match(path, { ...options, cacheName: NAME })) ??
    (await caches.match(path, options)) ??
    fetch(request)
  );
}

worker.addEventListener("install", (event) => event.waitUntil(save()));
worker.addEventListener("activate", (event) => event.waitUntil(deleteOld()));

// It waits until the page says it's a good time. See src/updates.ts.
worker.addEventListener("message", (event) => {
  if (event.data === "take over") worker.skipWaiting();
});

worker.addEventListener("fetch", (event) => {
  const { request } = event;
  const { origin, pathname } = new URL(request.url);
  if (request.method !== "GET" || origin !== location.origin) return;
  const path = pathname === "/index.html" ? "/" : pathname;
  // The page is the only file with the same address in every build. Those it loads have
  // names from what's in them, so it can never get one from another build.
  if (request.mode === "navigate" && path !== "/") return;
  event.respondWith(find(path, request));
});
