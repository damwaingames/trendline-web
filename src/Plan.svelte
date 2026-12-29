<script lang="ts">
import { tick } from "svelte";
import BreakDialog from "./BreakDialog.svelte";
import { breakBy, usualType, WEEKDAYS, weeksSinceBreak } from "./calendar";
import DateDialog from "./DateDialog.svelte";
import DayTypeDialog from "./DayTypeDialog.svelte";
import { type Day, daysBetween, showDay, today } from "./days";
import LikelyBreaks from "./LikelyBreaks.svelte";
import type { Model } from "./model";
import { showCount, showKcal, showList } from "./numbers";
import type { Break, DayType, Records } from "./records";
import { findTargets, thisWeek } from "./targets";

type Props = Records & { model: Model; onchanged: () => Promise<void> };
let { calendar, model, onchanged, ...records }: Props = $props();
const id = $props.id();
const now = today();

type Open =
  | { is: "type"; type: DayType | null }
  | { is: "date"; date: Day | null }
  | { is: "break"; rest: Break | null };
let open = $state.raw<Open | null>(null);
/** What was done, next to where they did it. */
let status = $state<Partial<Record<Open["is"], string>>>({});
/** The button for adding one of each. */
let adding = $state<Partial<Record<Open["is"], HTMLButtonElement>>>({});

const targets = $derived(
  findTargets(
    model,
    { ...records, calendar },
    model.trend(records.days, records.settings.guess_kcal),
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

/** A day's type, and what it usually is if they've changed it. */
function typeSays(date: Day, type: string): string {
  const usual = usualType(calendar, date);
  if (type === usual) return type;
  return `${type || "Plain day"}, usually ${usual || "a plain day"}`;
}

const next = $derived(breakBy(calendar, now));
const weeks_since = $derived(weeksSinceBreak(calendar, now));

function edit(what: Open) {
  status = {};
  open = what;
}

async function closed(done: string) {
  if (!open) return;
  const { is } = open;
  status = { [is]: done };
  open = null;
  await tick();
  // The button they pressed has gone if they removed something.
  if (document.activeElement === document.body) adding[is]?.focus();
}
</script>

{#snippet row(date: Day, says: string, kcal: number | null)}
  <span class="day">{showDay(date, now)}</span>
  {#if kcal !== null}
    <span>{showKcal(kcal)}</span>
  {/if}
  {#if says}
    <span class="more">{says}</span>
  {/if}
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
  {#if accepted || calendar.day_types.length}
    <ul class="days seven">
      {#each week as { date, type, kcal } (date)}
        <li>
          {#if calendar.day_types.length}
            <button type="button" onclick={() => edit({ is: "date", date })}>
              {@render row(date, typeSays(date, type), kcal)}
            </button>
          {:else}
            <div class="row">{@render row(date, type, kcal)}</div>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
  {#if calendar.day_types.length}
    {#if upcoming.length}
      <h3 id="{id}-later">Changed dates after this week</h3>
      <ul class="days" aria-labelledby="{id}-later">
        {#each upcoming as { date, type } (date)}
          <li>
            <button type="button" onclick={() => edit({ is: "date", date })}>
              {@render row(date, typeSays(date, type) || "Plain day", null)}
            </button>
          </li>
        {/each}
      </ul>
    {/if}
    <button
      type="button"
      class="quiet"
      bind:this={adding.date}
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
    bind:this={adding.type}
    onclick={() => edit({ is: "type", type: null })}
  >
    Add a day type
  </button>
  <p class="status" role="status">{status.type}</p>
</section>

<section class="card" aria-labelledby="{id}-breaks">
  <h2 id="{id}-breaks">Breaks</h2>
  <p>
    A break is time at your TDEE, to stay about the same weight. Some people take two
    weeks after 12 to 16 weeks of losing weight. You can plan one, or add one you've
    had.
  </p>
  {#if weeks_since !== null}
    <p>It's been {showCount(weeks_since, "week")} since your last break.</p>
  {/if}
  <LikelyBreaks records={{ ...records, calendar }} {model} {onchanged} />
  {#if calendar.breaks.length}
    <ul class="days">
      {#each calendar.breaks.toReversed() as rest (rest.first)}
        <li>
          <button type="button" onclick={() => edit({ is: "break", rest })}>
            <span class="day">
              {showDay(rest.first, now)}
              to {showDay(rest.last, now)}
            </span>
            <span class="more">
              {showCount(daysBetween(rest.first, rest.last) + 1, "day")}{rest === next
                ? `, ${rest.first <= now ? "on now" : "next"}`
                : ""}
            </span>
          </button>
        </li>
      {/each}
    </ul>
  {/if}
  <button
    type="button"
    class="quiet"
    bind:this={adding.break}
    onclick={() => edit({ is: "break", rest: null })}
  >
    Add a break
  </button>
  <p class="status" role="status">{status.break}</p>
</section>

{#if open?.is === "type"}
  <DayTypeDialog type={open.type} {calendar} {onchanged} onclose={closed} />
{:else if open?.is === "date"}
  <DateDialog date={open.date} {calendar} {onchanged} onclose={closed} />
{:else if open?.is === "break"}
  <BreakDialog rest={open.rest} {calendar} {onchanged} onclose={closed} />
{/if}
