<script lang="ts">
import { tick } from "svelte";
import DayDialog from "./DayDialog.svelte";
import { type Day, FIRST_DAY, showDay, today, withMissed } from "./days";
import { summaryOf } from "./describe";
import Field from "./Field.svelte";
import type { Model } from "./model";
import { showKcal, showWeight } from "./numbers";
import { type Days, NOTHING, type Rename, type Settings } from "./records";
import ShowMore, { MORE } from "./ShowMore.svelte";

type Props = {
  days: Days;
  renamed_scales: readonly Rename[];
  settings: Settings;
  model: Model;
  onchanged: () => Promise<void>;
};
let { days, renamed_scales, settings, model, onchanged }: Props = $props();
const now = today();

let shown = $state(MORE);
/** The newest day to show, or null for all of them. */
let top = $state<Day | null>(null);
/** Days they've gone to, which may have nothing logged. */
let visited = $state<Day[]>([]);
let wanted = $state(now);
let problem = $state<string>();
let open = $state<{ day: Day | null } | null>(null);
let status = $state("");
let another: HTMLButtonElement;
let find: HTMLFormElement;
let list = $state<HTMLElement>();

const all = $derived(
  days.size || visited.length ? withMissed([...days.keys(), ...visited, now]) : [],
);
const from = $derived(
  Math.max(
    0,
    all.findIndex((day) => !top || day <= top),
  ),
);
const leftOut = $derived(
  new Set(
    model
      .trend(days, settings.guess_kcal)
      .filter(({ left_out }) => left_out)
      .map(({ date }) => date),
  ),
);
const rows = $derived(
  all.slice(from, from + shown).map((day) => {
    const logged = days.get(day) ?? NOTHING;
    const more = summaryOf(logged);
    if (leftOut.has(day)) more.unshift("Weight left out of the trend");
    return { day, ...logged, more, isEmpty: !days.has(day) };
  }),
);

const focusRow = (at: number) =>
  list?.children[at]?.querySelector<HTMLElement>("button")?.focus();

async function goTo(event: SubmitEvent) {
  event.preventDefault();
  if (!(wanted >= FIRST_DAY && wanted <= now)) {
    problem = "Choose a day from 1950 up to today.";
    await tick();
    find.querySelector("input")?.focus();
    return;
  }
  status = "";
  if (!all.includes(wanted)) visited = [...visited, wanted];
  if (!rows.some(({ day }) => day === wanted)) {
    top = wanted;
    shown = MORE;
  }
  await tick();
  focusRow(rows.findIndex(({ day }) => day === wanted));
}

async function showNewer() {
  const next = Math.max(0, from - MORE);
  shown += from - next;
  top = next ? all[next] : null;
  await tick();
  focusRow(0);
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
  if (day && !all.includes(day)) another.focus();
}
</script>

<section class="card" aria-label="Logged days">
  <div class="buttons">
    <button type="button" class="quiet" bind:this={another} onclick={() => edit(null)}>
      Another day
    </button>
    <a class="button quiet" href="#import">Import entries</a>
  </div>
  <p class="status" role="status">{status}</p>
  {#if days.size}
    <div class="links">
      <a href="#past">What trendline would have said</a>
      {#if settings.plan.kind === "own"}
        <a href="#week">Work out a past week</a>
      {/if}
    </div>
  {/if}
  <form class="find" bind:this={find} onsubmit={goTo} novalidate>
    <Field
      label="Go to a date"
      type="date"
      min={FIRST_DAY}
      max={now}
      bind:problem
      bind:value={wanted}
    />
    <button type="submit" class="quiet">Go</button>
  </form>
  {#if all.length}
    {#if from > 0}
      <button type="button" class="quiet" onclick={showNewer}>Show newer</button>
    {/if}
    <ul class="days" bind:this={list}>
      {#each rows as { day, weight_kg, kcal, more, isEmpty } (day)}
        <li>
          <button type="button" onclick={() => edit(day)}>
            <span class="day">{showDay(day, now)}</span>
            {#if isEmpty}
              <span class="unseen">Nothing logged</span>
            {/if}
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
    <ShowMore bind:shown total={all.length - from} {list} focus="button" />
  {:else}
    <p>Nothing yet.</p>
  {/if}
</section>

{#if open}
  <DayDialog
    day={open.day}
    {days}
    {renamed_scales}
    {settings}
    {model}
    {onchanged}
    onclose={closed}
  />
{/if}
