<script lang="ts">
import { tick } from "svelte";
import Backup from "./Backup.svelte";
import Body from "./Body.svelte";
import { changeUnits, type Editing, renameBoxes, type Typed } from "./boxes";
import { hold } from "./busy";
import Charts from "./Charts.svelte";
import Choose from "./Choose.svelte";
import type { Time } from "./charts";
import Days from "./Days.svelte";
import { today } from "./days";
import EarlierWeek from "./EarlierWeek.svelte";
import Feedback from "./Feedback.svelte";
import { isGuessOver } from "./guess";
import Home from "./Home.svelte";
import { isExtra } from "./home";
import Import from "./Import.svelte";
import { wayToInstall } from "./install.svelte";
import Menu from "./Menu.svelte";
import { loadModel, type Model } from "./model";
import Past from "./Past.svelte";
import Plan from "./Plan.svelte";
import { pageAt, titleFor } from "./pages";
import type { Confirming } from "./past";
import type { ChartName } from "./records";
import Setup, { type TypedSettings } from "./Setup.svelte";
import Shortcuts from "./Shortcuts.svelte";
import { renamesSince } from "./scales";
import { askToKeep, deletePlaceholder, readAll, type Saved } from "./storage";
import { keepUpdated } from "./updates";

let model = $state.raw<Model>();
let saved = $state.raw<Saved>();
let unsaved = $state("");
let unloaded = $state("");
let isSlow = $state(false);
// The main screen's day, and what's typed there for it. They're kept here so that looking
// at another page doesn't lose what's typed, or move it to another day.
let now = $state(today());
let typed = $state<Typed>({});
// The same for any other day.
let editing = $state<Editing>({ on: today(), typed: {} });
// And for the settings.
let settingUp = $state.raw<TypedSettings>();
// Kept while the app is open, so they can check a date on another page and come back.
let confirming = $state.raw<Confirming | null>(null);
// The chart they last chose, and its time.
let chart = $state<ChartName>();
let time = $state<Time>("3 months");
let hash = $state(location.hash);
let heading: HTMLElement;
let home = $state<Home>();
/** Whether to go to today's weight once the main screen shows. */
let logging = false;

const way = $derived(wayToInstall());
const isTyping = $derived(
  [typed, editing.typed].some((typed) => Object.keys(typed).length > 0),
);
$effect(() => (isTyping || settingUp || confirming ? hold() : undefined));

const page = $derived(pageAt(hash, Boolean(saved?.settings)));
const title = $derived(titleFor(page));
const supervised = $derived(saved?.settings?.plan.kind === "supervised");
/** It opens on the first of those they've chosen, as in the terminal app. */
const firstChart = $derived(
  saved?.home.find((item): item is ChartName => !isExtra(item)) ?? "weight",
);
const latest_kg = $derived(
  [...(saved?.days ?? [])]
    .filter(([, { weight_kg }]) => weight_kg !== null)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .at(-1)?.[1].weight_kg ?? null,
);

async function refresh() {
  try {
    const before = saved;
    saved = await readAll();
    // It was typed over the old ones, so it could undo a backup's or another tab's.
    if (JSON.stringify(before?.settings) !== JSON.stringify(saved.settings)) {
      settingUp = undefined;
    }
    if (before?.settings && saved.settings) {
      const renames = renamesSince(before.renamed_scales, saved.renamed_scales);
      for (const each of [typed, editing.typed]) {
        changeUnits(each, before.settings, saved.settings);
        renameBoxes(each, renames);
      }
    }
    unsaved = "";
  } catch (error) {
    unsaved =
      error instanceof DOMException && error.name === "VersionError"
        ? "This is an old version of the app. Close its other tabs, then reload this one."
        : "This browser won't let the app save anything, so it can't be used here.";
  }
}

async function start() {
  // Firefox can take 15 seconds after an update, if it reloaded another tab too.
  setTimeout(() => {
    isSlow = true;
  }, 3000);
  deletePlaceholder();
  await refresh();
  if (saved?.settings) askToKeep();
  try {
    model = await loadModel();
  } catch {
    unloaded = "The calculations couldn't load. Check your connection, then reload.";
  }
  // Not before, as it fetches the same files. Safari sometimes fails one of the two.
  keepUpdated();
}

async function show(where: string) {
  hash = where;
  await tick();
  scrollTo(0, 0);
  if (logging && home) home.log();
  else heading.focus();
  logging = false;
}

function log() {
  if (page === "home") home?.log();
  else {
    logging = true;
    location.hash = "#home";
  }
}

function openChart(name: ChartName) {
  chart = name;
  location.hash = "#charts";
}

async function settingsSaved() {
  await refresh();
  askToKeep();
  if (location.hash === "#settings") location.hash = "#home";
  else await show(location.hash);
}

start();
</script>

<svelte:head>
  <title>{title === "trendline" ? "" : `${title} – `}trendline</title>
</svelte:head>
<svelte:window onhashchange={() => show(location.hash)} />
<svelte:document
  onvisibilitychange={() => {
    if (document.visibilityState === "visible") refresh();
  }}
/>

{#if saved?.settings}
  <button type="button" class="skip only-wide" onclick={() => heading.focus()}>
    Skip the menu
  </button>
  <Menu {page} {supervised} shortcuts={saved.shortcuts} onlog={log} />
{/if}

<header class={{ hushed: page === "home" }}>
  <h1 tabindex="-1" bind:this={heading}>
    {title}
  </h1>
  {#if page === "home"}
    <a class="button quiet" href="#settings">Settings</a>
  {:else if page === "days" ||
    page === "backup" ||
    page === "import" ||
    page === "plan" ||
    page === "body" ||
    page === "charts" ||
    page === "choose" ||
    page === "feedback"}
    <a class="button quiet" href="#home">Back</a>
  {:else if page === "past" || page === "week"}
    <a class="button quiet" href="#days">Back</a>
  {/if}
</header>

<aside class="notice" aria-label="Backups">
  <p>
    What you log is only saved on this device, so
    {#if saved?.settings && page !== "backup"}
      <a href="#backup">save a backup</a>
    {:else}
      save a backup
    {/if}
    now and then.
  </p>
</aside>

<main data-page={page}>
  {#if unsaved || unloaded}
    <p role="alert">{unsaved || unloaded}</p>
  {:else if !saved || !model}
    <p>Opening…</p>
    <p role="status">
      {isSlow
        ? "This can take around 20 seconds after an update. It'll open by itself."
        : ""}
    </p>
  {:else if page === "home" && saved.settings}
    <Home
      bind:this={home}
      {...saved}
      settings={saved.settings}
      {model}
      bind:typed
      bind:editing
      bind:now
      onchanged={refresh}
      onchart={openChart}
    />
  {:else if page === "days" && saved.settings}
    <Days
      bind:editing
      days={saved.days}
      renamed_scales={saved.renamed_scales}
      settings={saved.settings}
      {model}
      onchanged={refresh}
    />
  {:else if page === "past" && saved.settings}
    <Past
      days={saved.days}
      settings={saved.settings}
      weeks={saved.weeks}
      {model}
      bind:confirming
    />
  {:else if (page === "plan" || page === "week") &&
    saved.settings?.plan.kind === "supervised"}
    <p>
      Your care team sets your targets, so there's nothing to plan here. Any day types
      and breaks you had are kept, in case you need them again.
    </p>
  {:else if page === "week" && saved.settings}
    <EarlierWeek {...saved} settings={saved.settings} {model} onchanged={refresh} />
  {:else if page === "plan" && saved.settings}
    <Plan {...saved} settings={saved.settings} {model} onchanged={refresh} />
  {:else if page === "body" && saved.settings}
    <Body
      {...saved}
      settings={saved.settings}
      {model}
      onchanged={refresh}
      onchart={openChart}
    />
  {:else if page === "charts" && saved.settings}
    <Charts
      {...saved}
      settings={saved.settings}
      {model}
      bind:name={() => chart ?? firstChart, (name) => (chart = name)}
      bind:time
    />
  {:else if page === "choose" && saved.settings}
    <Choose
      home={saved.home}
      supervised={saved.settings.plan.kind === "supervised"}
      onchanged={refresh}
    />
  {:else if page === "backup"}
    <Backup
      {saved}
      {model}
      onchanged={refresh}
      onrestored={() => {
        confirming = null;
      }}
    />
  {:else if page === "feedback" && saved.settings}
    <Feedback days={saved.days} {model} />
  {:else if page === "import" && saved.settings}
    <Import {saved} settings={saved.settings} {model} onchanged={refresh} />
  {:else}
    {#if page === "setup"}
      <p>
        Weekly calorie targets, worked out from the weight and food you log. There's no
        account.
      </p>
      {#if way && way !== "button"}
        <p>
          If you want this {way.on} your {way.name}, add it before you start. {way.add}
          It doesn't share entries with {way.browser}.
        </p>
      {/if}
      <p>Used this before? <a href="#backup">Restore a backup</a></p>
      <p>
        You can import from MacroFactor, Cronometer or trendline's terminal app once
        you've set up.
      </p>
    {/if}
    <Setup
      settings={saved.settings}
      {latest_kg}
      guess_over={isGuessOver(saved.days)}
      bind:kept={settingUp}
      onsaved={settingsSaved}
    />
    {#if page === "settings"}
      <Shortcuts on={saved.shortcuts} onchanged={refresh} />
      <p class="buttons">
        {#if saved.settings?.plan.kind === "own"}
          <a class="button quiet narrow" href="#plan">Day types and breaks</a>
        {/if}
        <a class="button quiet narrow" href="#body">Body</a>
        <a class="button quiet narrow" href="#charts">Charts</a>
        <a class="button quiet" href="#choose">Main screen</a>
        <a class="button quiet" href="#backup">Back up or restore</a>
        <a class="button quiet" href="#import">Import entries</a>
        <a class="button quiet" href="#feedback">Feedback file</a>
      </p>
    {/if}
  {/if}
</main>

<footer>
  <a href="https://github.com/damwaingames/trendline-web">Source code on GitHub</a>
  <span>Version {__VERSION__}</span>
</footer>
