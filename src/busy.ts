/** Stops a new version of the app from reloading it in the middle of something. */

/** Every tab that's busy shares this lock, so any of them can tell. */
export const BUSY = "busy";
let count = 0;

export const isBusy = () => count > 0;

/** Busy until they call what this returns. */
export function hold(): () => void {
  count += 1;
  let release = () => {};
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  // It only fails if the page is closing, or if locks aren't there at all.
  navigator.locks?.request(BUSY, { mode: "shared" }, () => released).catch(() => {});
  let held = true;
  return () => {
    if (!held) return;
    held = false;
    count -= 1;
    release();
  };
}
