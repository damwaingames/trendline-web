<script lang="ts">
import { rowAfter } from "./arrows";
import { mondayOf } from "./calendar";
import { addDays, type Day, showDay } from "./days";
import { inTitle, labelOf, SOURCES } from "./describe";
import type { TrendDay } from "./model";
import { mean, round, showNumber, showSpan, sizeOf } from "./numbers";
import { type Days, FOOD, LENGTHS, type Logged, type Units } from "./records";

type Props = {
  table?: HTMLElement;
  /** The days to show, latest first. */
  shown: readonly { day: Day }[];
  days: Days;
  trend: readonly TrendDay[];
  units: Units;
  now: Day;
  /** The day that's open, or that they were last on. */
  on: Day;
  /** Whether it opens beside the table, instead of over it. */
  beside: boolean;
  /** Chooses a day. It's false if there's something to answer first. */
  onpick: (day: Day) => Promise<boolean>;
  /** Goes to the boxes for that day. */
  onopen: () => void;
};
let {
  table = $bindable(),
  shown,
  days,
  trend,
  units,
  now,
  on,
  beside,
  onpick,
  onopen,
}: Props = $props();
const id = $props.id();

const COLUMNS = FOOD.map((name) => ({
  name,
  label: inTitle(labelOf(name)),
  unit: name === "kcal" ? "kcal" : "g",
}));

const trends = $derived(new Map(trend.map((day) => [day.date, day])));
const inUnits = (kg: number) => showNumber(kg / sizeOf("weight_kg", units), 1);
const measured = (day?: Logged) =>
  LENGTHS.filter((name) => day?.[name] !== undefined).length;
const isMeasured = $derived(shown.some(({ day }) => measured(days.get(day))));

/** The shown days of each week. Its averages are for all of it, up to yesterday. */
const weeks = $derived(
  [...new Set(shown.map(({ day }) => mondayOf(day)))].map((monday) => {
    const all = Array.from({ length: 7 }, (_, n) => addDays(monday, n));
    const latest = all.findLast((day) => trends.has(day));
    return {
      monday,
      shown: shown.map(({ day }) => day).filter((day) => mondayOf(day) === monday),
      trend_kg: latest && trends.get(latest)?.trend_kg,
      averages: COLUMNS.map(({ name }) => {
        // Today isn't over, so its food can't be averaged with whole days.
        const eaten = all
          .filter((day) => day < now)
          .flatMap((day) => days.get(day)?.[name] ?? []);
        return eaten.length ? round(mean(eaten), 0) : null;
      }),
    };
  }),
);
/** The one that Tab goes to. The arrow keys go to the rest. */
const stop = $derived(shown.some(({ day }) => day === on) ? on : shown[0]?.day);

const dayAt = (target: EventTarget | null) =>
  (target as HTMLElement).closest<HTMLElement>("tr[data-day]")?.dataset.day;

async function click(event: MouseEvent) {
  const day = dayAt(event.target);
  if (!day || !(await onpick(day))) return;
  focus(day);
  // It's 0 for a key or a screen reader, which can't see what opened beside it.
  if (!beside || event.detail === 0) onopen();
}

const focus = (day: Day) =>
  table?.querySelector<HTMLElement>(`[data-day="${day}"] button`)?.focus();

async function key(event: KeyboardEvent) {
  const at = shown.findIndex(({ day }) => day === dayAt(event.target));
  const to = at === -1 ? null : rowAfter(event, at, shown.length);
  if (to === null) return;
  event.preventDefault();
  if (await onpick(shown[to].day)) focus(shown[to].day);
}
</script>

{#snippet cell(text: string)}
  <td>
    {#if text}
      {text}
    {:else}
      <span class="note" aria-hidden="true">–</span>
    {/if}
  </td>
{/snippet}

<div class="scroll">
  <table aria-labelledby="{id}-caption" bind:this={table}>
    <caption class="unseen" id="{id}-caption">
      Logged days
    </caption>
    <thead>
      <tr>
        <th scope="col">Day</th>
        <th scope="col">Weight <span>{units.unit}</span></th>
        <th scope="col">Trend <span>{units.unit}</span></th>
        {#each COLUMNS as { name, label, unit } (name)}
          <th scope="col">{label} <span>{unit}</span></th>
        {/each}
        <th scope="col">Body fat <span>%</span></th>
        {#if isMeasured}
          <th scope="col">Measured</th>
        {/if}
      </tr>
    </thead>
    {#each weeks as { monday, shown, trend_kg, averages } (monday)}
      <!-- Each day has a button for the keyboard. This lets a click be anywhere. -->
      <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
      <tbody onclick={click} onkeydown={key}>
        <tr class="week">
          <th scope="rowgroup" colspan="2">Week from {showDay(monday, now)}</th>
          <td>{trend_kg ? inUnits(trend_kg) : ""}</td>
          {#each averages as average, n (n)}
            <td>{average === null ? "" : showNumber(average)}</td>
          {/each}
          <td></td>
          {#if isMeasured}
            <td></td>
          {/if}
        </tr>
        {#each shown as day (day)}
          {const logged = $derived(days.get(day))}
          {const trend = $derived(trends.get(day))}
          <tr data-day={day} class={{ open: beside && day === on }}>
            <th scope="row">
              <button
                type="button"
                tabindex={day === stop ? 0 : -1}
                aria-current={beside && day === on ? "true" : undefined}
              >
                {showDay(day, now)}
              </button>
            </th>
            <td>
              {#if logged?.weight_kg}
                {inUnits(logged.weight_kg)}
                {#if trend?.left_out}
                  <span class="note under">left out</span>
                {/if}
              {:else}
                <span class="note" aria-hidden="true">–</span>
              {/if}
            </td>
            {@render cell(trend ? inUnits(trend.trend_kg) : "")}
            {#each COLUMNS as { name } (name)}
              {const value = $derived(logged?.[name] ?? null)}
              {@render cell(value === null ? "" : showNumber(value))}
            {/each}
            <td>
              {#each logged?.body_fat ?? [] as fat}
                <span class="under">{showSpan(fat).replace("%", "")}</span>
                <span class="note under">{SOURCES[fat.method]}</span>
              {:else}
                <span class="note" aria-hidden="true">–</span>
              {/each}
            </td>
            {#if isMeasured}
              {@render cell(measured(logged) ? String(measured(logged)) : "")}
            {/if}
          </tr>
        {/each}
      </tbody>
    {/each}
  </table>
</div>
