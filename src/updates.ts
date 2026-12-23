/**
 * Moves to a new version of the app once it's been saved by offline/worker.ts, without
 * reloading while they're in the middle of something in any tab.
 */
import { BUSY, isBusy } from "./busy";

/** Set by vite.config.ts. Private windows in some browsers have no workers. */
const workers = __OFFLINE__ ? navigator.serviceWorker : undefined;
const HOUR = 60 * 60 * 1000;

/** Another tab has moved to a new version, but this one was busy. */
let outdated = false;

/**
 * Waits until a version has taken over. Any sooner, a reload can need a connection. Safari
 * can miss this happening until it's reloaded, so it doesn't wait for long.
 */
const activated = (worker: ServiceWorker) =>
  new Promise<void>((resolve) => {
    const check = () => {
      if (worker.state === "activated") resolve();
    };
    worker.addEventListener("statechange", check);
    setTimeout(resolve, 1000);
    check();
  });

/** Moves to a version that's been saved, if there is one. It's true if it's reloading. */
export async function update(): Promise<boolean> {
  if (isBusy()) return false;
  if (outdated) {
    location.reload();
    return true;
  }
  const waiting = (await workers?.getRegistration())?.waiting;
  if (!waiting) return false;
  return navigator.locks.request(BUSY, { ifAvailable: true }, async (lock) => {
    // Without it, someone's typing or saving in another tab.
    if (!lock || isBusy()) return false;
    waiting.postMessage("take over");
    await activated(waiting);
    if (waiting.state === "installed") return false;
    // They could have come back and started typing by now.
    outdated = isBusy();
    if (!outdated) location.reload();
    return !outdated;
  });
}

/** Saves the app for offline use, then looks for new versions of it. */
export async function keepUpdated() {
  if (!workers) return;
  workers.addEventListener("controllerchange", async () => {
    if (workers.controller) await activated(workers.controller);
    if (isBusy()) outdated = true;
    else location.reload();
  });
  let checked = Date.now();
  document.addEventListener("visibilitychange", async () => {
    // Out of sight is the best time to reload.
    if (document.visibilityState === "hidden") await update();
    else if (Date.now() - checked > HOUR) {
      checked = Date.now();
      await registration?.update().catch(() => {});
    }
  });
  // Without a connection it can't check, and some browsers block this. Everything else
  // still works.
  const registration = await workers.register("/sw.js").catch(() => undefined);
}
