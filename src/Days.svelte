<script lang="ts">
import { tick } from "svelte";
import type { Editing } from "./boxes";
import DayDialog from "./DayDialog.svelte";
import DayTable from "./DayTable.svelte";
import { type Day, FIRST_DAY, showDay, today, withMissed } from "./days";
import { summaryOf } from "./describe";
import Field from "./Field.svelte";
import type { Model } from "./model";
import { showKcal, showWeight } from "./numbers";
import { type Days, NOTHING, type Rename, type Settings } from "./records";
import ShowMore, { MORE } from "./ShowMore.svelte";
import { wide } from "./wide";

type Props = {
  /** The day beside the table, or in the dialog on a phone. */
  editing: Editing;
  days: Days;
  renamed_scales: readonly Rename[];
  settings: Settings;
  model: Model;
  onchanged: () => Promise<void>;
};
let {
  editing = $bindable(),
  days,
  renamed_scales,
  settings,
  model,
  onchanged,
}: Props = $props();
const now = today();
const isTyping = $derived(Object.keys(editing.typed).length > 0);
// svelte-ignore state_referenced_locally
if (!isTyping) editing.on = now;

let shown = $state(MORE);
/** The newest day to show, or null for all of them. */
let top = $state<Day | null>(null);
/** Days they've gone to, which may have nothing logged. */
let visited = $state<Day[]>([]);
let wanted = $state(now);
let problem = $state<string>();
/** What the dialog is for on a phone, if it's open. */
let open = $state<"day" | "another day" | null>(null);
let dialog = $state<DayDialog>();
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
const trend = $derived(model.trend(days, settings.guess_kcal));
const leftOut = $derived(
  new Set(trend.filter(({ left_out }) => left_out).map(({ date }) => date)),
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
  list?.querySelectorAll<HTMLElement>("button")[at]?.focus();
const rowOf = (wanted: Day) => rows.findIndex(({ day }) => day === wanted);

/** Shows a day in the list, even if it has nothing logged. */
async function reveal(day: Day) {
  if (!all.includes(day)) visited = [...visited, day];
  if (rowOf(day) === -1) {
    top = day;
    shown = MORE;
  }
  await tick();
}

// If the window gets too small for the panel, what's typed there carries on in the dialog.
$effect(() => {
  if (wide.current) open = null;
  else if (isTyping) open ??= "day";
});

// It can also have moved on to the next day by itself.
$effect(() => {
  if (!wide.current) return;
  const { on } = editing;
  if (all.length && rowOf(on) === -1) reveal(on);
});

async function goTo(event: SubmitEvent) {
  event.preventDefault();
  if (!(wanted >= FIRST_DAY && wanted <= now)) {
    problem = "Choose a day from 1950 up to today.";
    await tick();
    find.querySelector("input")?.focus();
    return;
  }
  status = "";
  await reveal(wanted);
  if (!wide.current || (await dialog?.go(wanted))) focusRow(rowOf(wanted));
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
  editing.on = day ?? now;
  open = day ? "day" : "another day";
}

async function closed(done: string) {
  const wasDay = open === "day";
  open = null;
  editing.typed = {};
  status = done;
  await tick();
  // Its button has gone, so there's nothing for the browser to go back to.
  if (wasDay && !all.includes(editing.on)) another.focus();
}
</script>

<section class="card logged" aria-label="Logged days">
  <div class="tools">
    <div class="buttons">
      <button
        type="button"
        class="quiet narrow"
        bind:this={another}
        onclick={() => edit(null)}
      >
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
  </div>
  <div class="listed">
    {#if all.length}
      {#if from > 0}
        <button type="button" class="quiet" onclick={showNewer}>Show newer</button>
      {/if}
      {#if wide.current}
        <DayTable
          bind:table={list}
          shown={rows}
          {days}
          {trend}
          units={settings}
          {now}
          on={editing.on}
          onpick={(day) => dialog?.go(day)}
          onopen={() => dialog?.focus()}
        />
      {:else}
        <ul class="days" bind:this={list}>
          {#each rows as { day, weight_kg, kcal, more, isEmpty } (day)}
            <li>
              <button type="button" onclick={() => edit(day)}>
                <span class="day">{showDay(day, now)}</span>
                {#if isEmpty}
                  <span class="unseen">Nothing logged</span>
                {/if}
                <span
                  >{weight_kg === null
                    ? ""
                    : showWeight(weight_kg, settings.unit, 1)}</span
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
      {/if}
      <ShowMore bind:shown total={all.length - from} {list} focus="button" />
    {:else}
      <p>Nothing yet.</p>
    {/if}
  </div>
  {#if wide.current || open || isTyping}
    <DayDialog
      bind:this={dialog}
      bind:editing
      choose={open === "another day"}
      beside={wide.current}
      {days}
      {renamed_scales}
      {settings}
      {model}
      {onchanged}
      onclose={closed}
      onleave={() => focusRow(rowOf(editing.on))}
    />
  {/if}
</section>
