<script lang="ts">
import { type Basis, dayGiven, macroRows, wantedFor, whyNoCarbs } from "./basis";
import { type Day, showDay } from "./days";
import Figures from "./Figures.svelte";
import { LEAST_DAYS } from "./fibre";
import { type Model, type TrendDay, tdeeOf, tdeeOn } from "./model";
import { showKcal, showNumber, showRange, showWeights } from "./numbers";
import type { Lean, Settings, Week } from "./records";

type Props = {
  week: Week;
  model: Model;
  settings: Settings;
  /** What there is for macros now. */
  basis: Basis;
  /** It has to go back to when the week was given. */
  trend: readonly TrendDay[];
  now: Day;
};
let { week, model, settings, basis, trend, now }: Props = $props();

const NAMES = { dexa: "DEXA", eye: "estimate", scale: "scale" };
const unit = $derived(settings.unit);
const lean = $derived(week.macros?.lean);
const given = $derived(dayGiven(week, trend));
const tdee = $derived(given && tdeeOn(given));
const weighed = $derived(week.now?.date ?? given?.date);
const rows = $derived(macroRows(model, week));
const why = $derived(whyNoCarbs(model, week));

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

/** What's left for carbs, and how much fibre that allows for. */
function aboutCarbs({ macros, fibre_g: least }: Week): string {
  const rule = macros?.carbs;
  const left = "Carbs are the calories left, so more fat means fewer carbs.";
  if (!rule) return left;
  if (rule.style === "US") return `${left} They include fibre.`;
  const { fibre_g } = rule;
  if (fibre_g === null) {
    return `${left} They allow for 1 g of fibre with every 10 g of carbs, which is roughly usual in the UK. Once you've logged fibre on ${LEAST_DAYS} days, new targets allow for your average.`;
  }
  const why = fibre_g === least ? "the least you'd set" : "the average you'd logged";
  return `${left} They allow for ${showRange([fibre_g])} g of fibre a day, ${why}.`;
}
</script>

<div>
  {#if rows.length}
    <Figures {rows} />
  {/if}
  {#if why}
    <p>{why}</p>
  {/if}
  <details>
    <summary>
      Based on your TDEE{week.macros
        ? ` and ${lean ? NAMES[lean.method] : "goal weight"}`
        : ""}
    </summary>
    <p>
      It's from a TDEE of
      {showKcal(tdeeOf(week))}{tdee
        ? `, likely between ${showNumber(tdee.low)} and ${showKcal(tdee.high)}`
        : ""}{weighed ? `, as of your weigh-in on ${showDay(weighed, now)}` : ""}.
      {#if tdee?.mostly_guess}
        That was still mostly a guess.
      {/if}
    </p>
    {#if week.macros}
      {const { kg, lean } = $derived(week.macros)}
      {#if lean}
        <p>
          Protein and fat are for everything in you that isn't fat, which is
          {about(kg, lean)}. That's {reading(lean)}.
        </p>
        {#if trend[0] && lean.day < trend[0].date}
          <p>
            That was before your first weigh-in, so this assumes you weighed the same
            then. If you didn't, log your weight from that day.
          </p>
        {/if}
      {:else}
        <p>
          Protein and fat are for your goal weight, {showWeights([kg], unit)}, until
          there's body fat to go by.
        </p>
      {/if}
      <p>{aboutCarbs(week)}</p>
    {:else if !basis.lean && !basis.goals.length}
      <p>
        For protein, fat and carbs, log {wantedFor(settings)}, or add
        {settings.goals.bmi === null ? "a goal weight or BMI" : "your height"} in
        <a href="#settings">settings</a>.
      </p>
    {/if}
  </details>
</div>
