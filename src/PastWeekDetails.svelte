<script lang="ts">
import { type Day, showDay } from "./days";
import { showKcal, showNumber } from "./numbers";
import type { PastWeek } from "./past";
import type { Unit } from "./records";
import { explain } from "./targets";

type Props = { week: PastWeek; unit: Unit; now: Day };
let { week, unit, now }: Props = $props();

/** With fewer, the average can be far from what they really ate. */
const DAYS_TO_COMPARE = 4;

const tdee = $derived(week.by_then?.tdee);
const target = $derived(week.by_then?.target);

const difference = $derived.by(() => {
  if (!target || week.ate_kcal === null) return null;
  if (week.logged < DAYS_TO_COMPARE) return `Needs ${DAYS_TO_COMPARE} days of food`;
  const more = Math.round(week.ate_kcal) - target.kcal;
  if (!more) return "The same";
  return `${showNumber(Math.abs(more))} ${more > 0 ? "more" : "less"}`;
});
</script>

{#snippet likely()}
  {#if tdee}
    <p>TDEE was likely between {showNumber(tdee.low)} and {showKcal(tdee.high)}.</p>
    {#if tdee.mostly_guess}
      <p>It was still mostly a guess.</p>
    {/if}
  {/if}
{/snippet}

<h3 tabindex="-1">
  {showDay(week.start, now)}
  {week.last === week.start ? "" : `to ${showDay(week.last, now)}`}
</h3>
<dl>
  <div>
    <dt>You ate</dt>
    <dd>
      {week.ate_kcal === null
        ? "No food logged"
        : `${showKcal(week.ate_kcal)} a day (${week.logged} of ${week.days} days)`}
    </dd>
  </div>
  {#if target}
    <div>
      <dt>trendline</dt>
      <dd>{showKcal(target.kcal)} a day</dd>
    </div>
  {/if}
  {#if difference}
    <div>
      <dt>Difference</dt>
      <dd>{difference}</dd>
    </div>
  {/if}
  {#if tdee}
    <div>
      <dt>TDEE then</dt>
      <dd>{showKcal(tdee.kcal)}</dd>
    </div>
  {/if}
</dl>
{#if week.supervised}
  <p>Your care team set your target.</p>
{/if}
{#if target}
  <details>
    <summary>Why {showKcal(target.kcal)}</summary>
    {#each explain(target, unit, true) as text (text)}
      <p>{text}</p>
    {/each}
    {@render likely()}
  </details>
{:else if tdee}
  {@render likely()}
{:else}
  <p>
    Not enough was logged the week before for a {week.supervised ? "TDEE" : "target"}.
  </p>
{/if}
