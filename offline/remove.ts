/**
 * Goes out in place of worker.ts when OFFLINE is false in switch.ts. It takes over from whichever one
 * is there, deletes what it saved, and removes itself. Entries aren't touched.
 */
const worker = self as unknown as ServiceWorkerGlobalScope;

worker.addEventListener("install", () => worker.skipWaiting());
worker.addEventListener("activate", (event) => event.waitUntil(remove()));

async function remove() {
  const names = (await caches.keys()).filter((name) => name.startsWith("trendline-"));
  await Promise.all(names.map((name) => caches.delete(name)));
  await worker.registration.unregister();
}
