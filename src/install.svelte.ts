/** Whether the app is installed, and how to install it here. */

/** What Chrome gives a page so that it can have its own install button. */
interface InstallPrompt extends Event {
  prompt(): Promise<{ outcome: "accepted" | "dismissed" }>;
}

/** Somewhere Safari puts an installed app, which then has its own entries. */
interface Place {
  name: string;
  on: "on" | "in";
  /** How to add it. */
  add: string;
  /** Why they'd want to. */
  why: string;
  /** What it doesn't share entries with. */
  browser: string;
}
const HOME_SCREEN: Place = {
  name: "Home Screen",
  on: "on",
  add: "Tap your browser's Share button, which may be in its ⋯ menu. Choose Add to Home Screen, and leave Open as Web App on.",
  why: "Your browser can delete what you've logged if you don't open this for a week. It doesn't do that to an app on your Home Screen.",
  browser: "your browser",
};
const DOCK: Place = {
  name: "Dock",
  on: "in",
  add: "In Safari's menus, choose File, then Add to Dock.",
  why: "Safari can delete what you've logged if you don't open this for a week. An app in your Dock keeps its own entries, separate from Safari's.",
  browser: "Safari",
};

/** With a button, the browser can install it, and what's logged comes with it. */
export type Way = Place | "button";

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
  if (isPhoneOrPad) return HOME_SCREEN;
  if (isMacSafari) return DOCK;
  return prompt ? "button" : null;
}

export async function install() {
  // Each one only works once. The browser sends another if they say no.
  const asked = prompt;
  prompt = undefined;
  await asked?.prompt();
}
