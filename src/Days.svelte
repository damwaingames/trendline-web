<script lang="ts">
import { tick } from "svelte";
import DayDialog from "./DayDialog.svelte";
import { type Day, showDay, today } from "./days";
import { summaryOf } from "./describe";
import type { Model } from "./model";
import { showKcal, showWeight } from "./numbers";
import type { Days, Settings } from "./records";
import ShowMore, { MORE } from "./ShowMore.svelte";

type Props = {
  days: Days;
  settings: Settings;
  model: Model;
  onchanged: () => Promise<void>;
};
let { days, settings, model, onchanged }: Props = $props();
const now = today();

let shown = $state(MORE);
let open = $state<{ day: Day | null } | null>(null);
let status = $state("");
let another: HTMLButtonElement;
let list = $state<HTMLElement>();

const logged = $derived([...days].sort(([a], [b]) => (a < b ? 1 : -1)));
const rows = $derived(
  logged
    .slice(0, shown)
    .map(([day, entry]) => ({ day, ...entry, more: summaryOf(entry) })),
);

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
      {#each rows as { day, weight_kg, kcal, more } (day)}
        <li>
          <button type="button" onclick={() => edit(day)}>
            <span class="day">{showDay(day, now)}</span>
            <span
              >{weight_kg === null ? "" : showWeight(weight_kg, settings.unit, 1)}</span
            >
            <span>{kcal === null ? "" : showKcal(kcal)}</span>
            {#if more.length}
              <span class="more">
                {#each more as part (part)}
                  <span class="part">{part}</span>
                {/each}
              </span>
            {/if}
          </button>
        </li>
      {/each}
    </ul>
    <ShowMore bind:shown total={logged.length} {list} focus="button" />
  {:else}
    <p>Nothing yet.</p>
  {/if}
</section>

{#if open}
  <DayDialog day={open.day} {days} {settings} {model} {onchanged} onclose={closed} />
{/if}
