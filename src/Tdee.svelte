<script lang="ts">
import type { About } from "./charts";
import { showKcal, showNumber } from "./numbers";
import { findWait } from "./targets";

type Props = {
  about: About;
  /** Whether they seem to eat more on days they don't log. */
  eats_more: boolean;
  large: boolean;
};
let { about, eats_more, large }: Props = $props();
const { settings, days } = $derived(about.records);
const wait = $derived(findWait(settings, days, about.now));
const tdee = $derived(about.model.tdee(about.trend, days, settings.guess_kcal));
</script>

{#if wait}
  <p>
    TDEE is the calories you burn in a day. It needs three weeks of weight and food,
    because until then it mostly follows what you've been eating.
  </p>
  {#if tdee}
    <p>So far, it's likely between {showNumber(tdee.low)} and {showKcal(tdee.high)}.</p>
  {/if}
{:else if tdee}
  <p class={["figure", { large }]}>{showNumber(tdee.kcal)} <span>kcal</span></p>
  <p>
    That's roughly what you burn in a day. It's likely between
    {showNumber(tdee.low)} and {showKcal(tdee.high)}.
  </p>
  {#if tdee.mostly_guess}
    <p>
      This is still mostly a guess. Weighing in and logging your food on more days will
      help.
    </p>
  {/if}
  {#if eats_more}
    <p>
      On days you don't log, you seem to eat more or move less. Logging them would make
      this more accurate. Rough figures are fine if they aren't usually too low.
    </p>
  {/if}
{:else}
  <p>
    This is roughly what you burn in a day. It needs
    {about.trend.length ? "some food logged" : "at least one weigh-in"}.
  </p>
{/if}
