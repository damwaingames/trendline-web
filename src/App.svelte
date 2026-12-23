<script lang="ts">
import { tick } from "svelte";
import { today } from "./days";
import Home from "./Home.svelte";
import { loadModel, type Model } from "./model";
import Setup from "./Setup.svelte";
import { deletePlaceholder, readAll, type Saved } from "./storage";

let model = $state.raw<Model>();
let saved = $state.raw<Saved>();
let unsaved = $state("");
let unloaded = $state("");
let now = $state(today());
let typing = $state(false);
let hash = $state(location.hash);
let heading: HTMLElement;

const page = $derived(
  !saved?.settings ? "setup" : hash === "#settings" ? "settings" : "home",
);
const latest_kg = $derived(
  [...(saved?.days ?? [])]
    .filter(([, { weight_kg }]) => weight_kg !== null)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .at(-1)?.[1].weight_kg ?? null,
);

async function refresh() {
  // Not under someone's fingers, as the day is part of what they're filling in.
  if (!typing) now = today();
  try {
    saved = await readAll();
    unsaved = "";
  } catch (error) {
    unsaved =
      error instanceof DOMException && error.name === "VersionError"
        ? "This is an old version of the app. Close its other tabs, then reload this one."
        : "This browser won't let the app save anything, so it can't be used here.";
  }
}

async function start() {
  deletePlaceholder();
  await refresh();
  try {
    model = await loadModel();
  } catch {
    unloaded = "The calculations couldn't load. Check your connection, then reload.";
  }
}

async function show(where: string) {
  hash = where;
  typing = false;
  await tick();
  scrollTo(0, 0);
  heading.focus();
}

async function settingsSaved() {
  await refresh();
  if (location.hash === "#settings") location.hash = "#home";
  else await show(location.hash);
}

start();
</script>

<svelte:window onhashchange={() => show(location.hash)} />
<svelte:document
  onvisibilitychange={() => {
    if (document.visibilityState === "visible") refresh();
  }}
/>

<header>
  <h1 tabindex="-1" bind:this={heading}>
    {page === "settings" ? "Settings" : "trendline"}
  </h1>
  {#if page === "home"}
    <a class="button quiet" href="#settings">Settings</a>
  {/if}
</header>

<main>
  <aside class="notice" aria-label="Not ready yet">
    <p>
      <strong>This app isn't ready yet.</strong> What you log is only saved in this
      browser, and an update could lose it. Keep a copy of anything you need somewhere
      else.
    </p>
  </aside>

  {#if unsaved || unloaded}
    <p role="alert">{unsaved || unloaded}</p>
  {:else if !saved || !model}
    <p>Opening…</p>
  {:else if page === "home" && saved.settings}
    <Home
      days={saved.days}
      settings={saved.settings}
      {model}
      {now}
      bind:typing
      onchanged={refresh}
    />
  {:else}
    {#if page === "setup"}
      <p>
        Weekly calorie targets, worked out from the weight and food you log. There's no
        account.
      </p>
    {/if}
    <Setup settings={saved.settings} {latest_kg} onsaved={settingsSaved} />
  {/if}
</main>

<footer>
  <a href="https://github.com/damwaingames/trendline-web">Source code on GitHub</a>
</footer>
