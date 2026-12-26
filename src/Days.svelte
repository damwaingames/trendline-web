<script lang="ts">
import { tick } from "svelte";
import DayDialog from "./DayDialog.svelte";
import { type Day, showDay, today } from "./days";
import type { Model } from "./model";
import { showKcal, showWeight } from "./numbers";
import type { Days, Settings } from "./records";

type Props = {
  days: Days;
  settings: Settings;
  model: Model;
  onchanged: () => Promise<void>;
};
let { days, settings, model, onchanged }: Props = $props();
const now = today();

const MORE = 30;
let shown = $state(MORE);
let open = $state<{ day: Day | null } | null>(null);
let status = $state("");
let another: HTMLButtonElement;
let list = $state<HTMLElement>();

const logged = $derived([...days].sort(([a], [b]) => (a < b ? 1 : -1)));

async function showMore() {
  const next = shown;
  shown += MORE;
  await tick();
  // The button may have gone, and what it added is before it.
  list?.children[next]?.querySelector("button")?.focus();
}

function edit(day: Day | null) {
  status = "";
  open = { day };
}

async function closed(done: string) {
  const { day } = open ?? {};
  open = null;
  status = done;
  await tick();
  // Its button has gone, so there's nothing for the browser to go back to.
  if (day && !days.has(day)) another.focus();
}
</script>

<section class="card" aria-label="Logged days">
  <div class="buttons">
    <button type="button" class="quiet" bind:this={another} onclick={() => edit(null)}>
      Log another day
    </button>
    <a class="button quiet" href="#import">Import entries</a>
  </div>
  <p class="status" role="status">{status}</p>
  {#if logged.length}
    <a class="alone" href="#past">What trendline would have said</a>
    <ul class="days" bind:this={list}>
      {#each logged.slice(0, shown) as [day, { weight_kg, kcal }] (day)}
        <li>
          <button type="button" onclick={() => edit(day)}>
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
      <button type="button" class="quiet" onclick={showMore}>Show more</button>
    {/if}
  {:else}
    <p>Nothing yet.</p>
  {/if}
</section>

{#if open}
  <DayDialog day={open.day} {days} {settings} {model} {onchanged} onclose={closed} />
{/if}
