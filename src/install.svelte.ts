/** Whether the app is installed, and how to install it here. */

/** What Chrome gives a page so that it can have its own install button. */
interface InstallPrompt extends Event {
  prompt(): Promise<{ outcome: "accepted" | "dismissed" }>;
}

export type Way =
  /** iPhone or iPad, where a Home Screen app has its own entries. */
  | "home screen"
  /** Safari on a Mac, where the same is true of an app in the Dock. */
  | "dock"
  /** The browser can install it, and what's logged comes with it. */
  | "button";

const { userAgent, maxTouchPoints } = navigator;
// An iPad says it's a Mac unless it's asked for the mobile site, but no Mac has a touch
// screen. Every browser on either is Safari underneath, or saves things as Safari does.
export const isPhoneOrPad =
  /iPhone|iPad|iPod/.test(userAgent) ||
  (userAgent.includes("Macintosh") && maxTouchPoints > 1);
// No other browser there says which version of Safari it is.
const isMacSafari =
  !isPhoneOrPad && userAgent.includes("Macintosh") && userAgent.includes("Version/");

const standalone = matchMedia("(display-mode: standalone)");
const isStandalone = () =>
  standalone.matches || ("standalone" in navigator && navigator.standalone === true);

let installed = $state(isStandalone());
let prompt = $state.raw<InstallPrompt>();

standalone.addEventListener("change", () => {
  installed = isStandalone();
});
addEventListener("beforeinstallprompt", (event) => {
  // Chrome would show its own pop-up.
  event.preventDefault();
  prompt = event as InstallPrompt;
});
addEventListener("appinstalled", () => {
  prompt = undefined;
});

/** How to install it here, or null if it's installed already or this browser can't. */
export function wayToInstall(): Way | null {
  if (installed) return null;
  if (isPhoneOrPad) return "home screen";
  if (isMacSafari) return "dock";
  return prompt ? "button" : null;
}

export async function install() {
  // Each one only works once. The browser sends another if they say no.
  const asked = prompt;
  prompt = undefined;
  await asked?.prompt();
}
