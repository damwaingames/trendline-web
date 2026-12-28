<script lang="ts">
import { endsWithoutCarbs, isVaried, kindRows, macroRows } from "./basis";
import { type Day, showDay } from "./days";
import Figures from "./Figures.svelte";
import type { Model } from "./model";
import { showWeights } from "./numbers";
import type { Lean, Unit, Week } from "./records";

type Props = {
  week: Week;
  model: Model;
  unit: Unit;
  /** The first weigh-in there is. */
  first: Day;
  now: Day;
};
let { week, model, unit, first, now }: Props = $props();

const NAMES = { dexa: "DEXA", eye: "estimate", scale: "scale" };
const rows = $derived(macroRows(model, week));
const kinds = $derived(kindRows(model, week));
const without = $derived(endsWithoutCarbs(model, week));
const who = $derived(isVaried(week) ? "On some days, protein" : "Protein");

function about(kg: number, { low_kg, high_kg }: Lean): string {
  const [middle, ends] = [
    showWeights([kg], unit),
    showWeights([low_kg, high_kg], unit),
  ];
  return `about ${middle}${ends === middle ? "" : ` (${ends})`}`;
}

function reading({ method, device, day }: Lean): string {
  const name = `your ${NAMES[method]}${device ? `, ${device},` : ""}`;
  return method === "scale"
    ? `the average from ${name} over the 7 days to ${showDay(day, now)}`
    : `from ${name} on ${showDay(day, now)}, and how your weight has changed since`;
}
</script>

{#if rows.length || kinds.length}
  <div>
    <Figures {rows} />
    <Figures rows={kinds} />
    {#if without}
      <p>
        {without === 1 ? "At the top of your protein range, protein" : who}
        and fat alone use up these calories.
      </p>
    {/if}
    {#if week.macros}
      {const { kg, lean } = $derived(week.macros)}
      <details>
        <summary>Based on your {lean ? NAMES[lean.method] : "goal weight"}</summary>
        {#if lean}
          <p>
            Protein and fat are for everything in you that isn't fat, which is
            {about(kg, lean)}. That's {reading(lean)}. Carbs are the calories left.
          </p>
          {#if lean.day < first}
            <p>
              That was before your first weigh-in, so this assumes you weighed the same
              then. If you didn't, log your weight from that day.
            </p>
          {/if}
        {:else}
          <p>
            Protein and fat are for your goal weight, {showWeights([kg], unit)}, until
            there's body fat to go by. Carbs are the calories left.
          </p>
        {/if}
      </details>
    {/if}
  </div>
{/if}
