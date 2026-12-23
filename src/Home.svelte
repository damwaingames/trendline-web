<script lang="ts">
import { tick } from "svelte";
import DayDialog from "./DayDialog.svelte";
import { addDays, type Day, showDay, today } from "./days";
import EntryForm from "./EntryForm.svelte";
import type { Model } from "./model";
import { showKcal, showWeight } from "./numbers";
import type { Days, Settings } from "./records";
import { findTargets } from "./targets";

type Props = {
  days: Days;
  settings: Settings;
  model: Model;
  onchanged: () => Promise<void>;
};
let { days, settings, model, onchanged }: Props = $props();

const MORE = 30;
let shown = $state(MORE);
let open = $state<{ day: Day | null } | null>(null);
let status = $state("");
let heading: HTMLElement;

let now = $state(today());
let entry: EntryForm;
const yesterday = $derived(addDays(now, -1));
const logged = $derived([...days].sort(([a], [b]) => (a < b ? 1 : -1)));
const targets = $derived(findTargets(model, settings, days, now));

function movedOn(): boolean {
  const before = now;
  now = today();
  return now !== before;
}

/** Not under someone's fingers, as the day is part of what they're filling in. */
function comeBack() {
  if (document.visibilityState === "visible" && !entry.isTyping()) movedOn();
}

async function closed() {
  const { day } = open ?? {};
  open = null;
  await tick();
  // Its button has gone, so there's nothing for the browser to go back to.
  if (day && !days.has(day)) heading.focus();
}
</script>

<svelte:document onvisibilitychange={comeBack} />

<section class="card" aria-label="Log">
  <EntryForm
    bind:this={entry}
    weightLabel="Weight today, {showDay(now, now)}"
    weightOn={now}
    kcalLabel="Calories yesterday, {showDay(yesterday, now)}"
    kcalOn={yesterday}
    {days}
    {settings}
    {model}
    {movedOn}
    onsaved={onchanged}
  />
</section>

<section class="card">
  <h2>Targets</h2>
  {#if targets.kind === "supervised"}
    <p>
      Your care team's target is <strong>{showKcal(targets.kcal)}</strong> a day. The
      app doesn't set any of its own.
    </p>
  {:else if targets.kind === "waiting"}
    <p>
      They can start on <strong>{showDay(targets.until, now)}</strong> if you keep
      logging weight and food. That's
      {targets.days === 1 ? "1 day" : `${targets.days} days`} from now.
    </p>
    <p>
      If you know roughly what you burn a day, add it in
      <a href="#settings">settings</a>
      and there's no wait.
    </p>
  {:else if targets.kind === "no weight"}
    <p>These need at least one weigh-in.</p>
  {:else}
    <p>There's enough here to work them out. A later version will show them.</p>
  {/if}
</section>

<section class="card">
  <h2 tabindex="-1" bind:this={heading}>Logged days</h2>
  <button
    type="button"
    class="quiet"
    onclick={() => {
      open = { day: null };
    }}
  >
    Log another day
  </button>
  <p class="status" role="status">{status}</p>
  {#if logged.length}
    <ul class="days">
      {#each logged.slice(0, shown) as [day, { weight_kg, kcal }] (day)}
        <li>
          <button
            type="button"
            onclick={() => {
              open = { day };
            }}
          >
            <span class="day">{showDay(day, now)}</span>
            <span
              >{weight_kg === null ? "" : showWeight(weight_kg, settings.unit, 1)}</span
            >
            <span>{kcal === null ? "" : showKcal(kcal)}</span>
          </button>
        </li>
      {/each}
    </ul>
    {#if logged.length > shown}
      <button
        type="button"
        class="quiet"
        onclick={() => {
          shown += MORE;
        }}
      >
        Show more
      </button>
    {/if}
  {:else}
    <p>Nothing yet.</p>
  {/if}
</section>

{#if open}
  <DayDialog
    day={open.day}
    {days}
    {settings}
    {model}
    onchanged={(what) => {
      status = what;
      return onchanged();
    }}
    onclose={closed}
  />
{/if}
