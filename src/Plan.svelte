<script lang="ts">
import { tick } from "svelte";
import { WEEKDAYS } from "./calendar";
import DateDialog from "./DateDialog.svelte";
import DayTypeDialog from "./DayTypeDialog.svelte";
import { type Day, showDay, today } from "./days";
import type { Model } from "./model";
import { showKcal, showList } from "./numbers";
import type { DayType, Records } from "./records";
import { findTargets, thisWeek } from "./targets";

type Props = Records & { model: Model; onchanged: () => Promise<void> };
let { settings, days, weeks, calendar, model, onchanged }: Props = $props();
const id = $props.id();
const now = today();

type Open = { is: "type"; type: DayType | null } | { is: "date"; date: Day | null };
let open = $state.raw<Open | null>(null);
/** What was done, next to where they did it. */
let status = $state<Partial<Record<Open["is"], string>>>({});
let add = $state<HTMLButtonElement>();
let another = $state<HTMLButtonElement>();

const targets = $derived(
  findTargets(
    model,
    { settings, days, weeks, calendar },
    model.trend(days, settings.guess_kcal),
    now,
  ),
);
const accepted = $derived(targets.kind === "ready" ? targets.accepted : null);
const offer = $derived(targets.kind === "ready" ? targets.offer : null);
const week = $derived(thisWeek(model, calendar, accepted, now));
const upcoming = $derived(calendar.changed.filter(({ date }) => date > week[6].date));

function about({ name, extra_kcal }: DayType): string {
  const usual = WEEKDAYS.filter((_, n) => calendar.usual_week[n] === name);
  return `${showKcal(extra_kcal)} extra${usual.length ? `, usually on ${showList(usual)}` : ""}`;
}

function edit(what: Open) {
  status = {};
  open = what;
}

async function closed(done: string) {
  const isDate = open?.is === "date";
  if (open) status = { [open.is]: done };
  open = null;
  await tick();
  // The button they pressed has gone if they removed something.
  if (document.activeElement === document.body) (isDate ? another : add)?.focus();
}
</script>

{#snippet row(date: Day, type: string, kcal: number | null)}
  <span class="day">{showDay(date, now)}</span>
  <span>{type}</span>
  <span>{kcal === null ? "" : showKcal(kcal)}</span>
{/snippet}

<section class="card" aria-labelledby="{id}-week">
  <h2 id="{id}-week">Each day this week</h2>
  {#if !accepted}
    <p>Each day's calories show here once you've accepted a target.</p>
  {:else if offer}
    <p>
      There's a new target to accept on the <a href="#home">main screen</a>. Until you
      do, these are the ones you're on.
    </p>
  {/if}
  <ul class="days">
    {#each week as { date, type, kcal } (date)}
      <li>
        {#if calendar.day_types.length}
          <button type="button" onclick={() => edit({ is: "date", date })}>
            {@render row(date, type, kcal)}
          </button>
        {:else}
          <div class="row">{@render row(date, type, kcal)}</div>
        {/if}
      </li>
    {/each}
  </ul>
  {#if calendar.day_types.length}
    {#if upcoming.length}
      <h3 id="{id}-later">Changed dates after this week</h3>
      <ul class="days" aria-labelledby="{id}-later">
        {#each upcoming as { date, type } (date)}
          <li>
            <button type="button" onclick={() => edit({ is: "date", date })}>
              {@render row(date, type || "Plain day", null)}
            </button>
          </li>
        {/each}
      </ul>
    {/if}
    <button
      type="button"
      class="quiet"
      bind:this={another}
      onclick={() => edit({ is: "date", date: null })}
    >
      Change another date
    </button>
  {/if}
  <p class="status" role="status">{status.date}</p>
</section>

<section class="card" aria-labelledby="{id}-types">
  <h2 id="{id}-types">Day types</h2>
  <p>
    If you need more on some days, such as training days, give them extra calories.
    Other days get less, so the week averages the same.
  </p>
  {#if calendar.day_types.length}
    <ul class="days">
      {#each calendar.day_types as type (type.name)}
        <li>
          <button type="button" onclick={() => edit({ is: "type", type })}>
            <span class="day">{type.name}</span>
            <span class="more">{about(type)}</span>
          </button>
        </li>
      {/each}
    </ul>
  {/if}
  <button
    type="button"
    class="quiet"
    bind:this={add}
    onclick={() => edit({ is: "type", type: null })}
  >
    Add a day type
  </button>
  <p class="status" role="status">{status.type}</p>
</section>

{#if open?.is === "type"}
  <DayTypeDialog type={open.type} {calendar} {onchanged} onclose={closed} />
{:else if open?.is === "date"}
  <DateDialog date={open.date} {calendar} {onchanged} onclose={closed} />
{/if}
