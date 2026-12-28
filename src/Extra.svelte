<script lang="ts">
import type { Snippet } from "svelte";
import { isBreak, planOn, weeksSinceBreak } from "./calendar";
import type { About } from "./charts";
import { showDay } from "./days";
import { type Extra, nameOf, rateOf, unloggedIn } from "./home";
import { round, showCount, showKcal, showList, showNumber } from "./numbers";
import type { Targets } from "./targets";
import { findChange, whyChanged } from "./why";

type Props = {
  name: Extra;
  about: About;
  targets: Targets;
  large: boolean;
  /** The break they're on, or the next one, which the target's card has otherwise. */
  breaks: Snippet;
};
let { name, about, targets, large, breaks }: Props = $props();
const id = $props.id();
const { settings, calendar, days } = $derived(about.records);
const now = $derived(about.now);

const rate = $derived(rateOf(about.trend));
const percent = $derived(rate && round(rate.percent, 2));
const aim = $derived(
  settings.plan.kind === "own" ? planOn(calendar, settings.plan, now) : null,
);
const change = $derived(findChange(targets, about.records.weeks, now));
const reasons = $derived(change ? whyChanged(change, calendar) : []);
const by = $derived(change ? change.week.kcal - change.before.kcal : 0);
const weeks_since = $derived(
  isBreak(calendar, now) ? null : weeksSinceBreak(calendar, now),
);
const unlogged = $derived(unloggedIn(days, now));
const missing = $derived(
  Object.entries(unlogged ?? {})
    .filter(([, count]) => count)
    .map(([what, count]) => `${what} on ${showCount(count, "day")}`),
);
</script>

<section class="card" aria-labelledby="{id}-title">
  <h2 id="{id}-title" tabindex="-1">{nameOf(name)}</h2>
  {#if name === "rate"}
    {#if rate && percent !== null}
      <p class={["figure", { large }]}>
        {percent ? showNumber(Math.abs(percent), 2) : "0"}% <span>a week</span>
      </p>
      <p>
        {percent
          ? `That's how fast you ${percent < 0 ? "lost" : "gained"} weight`
          : "You stayed about the same weight"}
        in the {rate.days === 28 ? "4 weeks" : showCount(rate.days, "day")}
        to {showDay(rate.last, now)}.
      </p>
    {:else}
      <p>This needs weigh-ins on at least two days.</p>
    {/if}
    {#if aim?.goal === "stay"}
      <p>You're aiming to stay about the same.</p>
    {:else if aim}
      <p>You're aiming to {aim.goal} {aim.rate}% a week.</p>
    {/if}
  {:else if name === "unlogged"}
    <p>
      {#if !unlogged}
        You haven't logged any food or weight yet.
      {:else if missing.length}
        In the last 7 days, not counting today: no {showList(missing)}.
      {:else}
        There's nothing missing from the last 7 days, not counting today.
      {/if}
    </p>
  {:else if !aim}
    <p>Your care team sets your target, so there's nothing to show here.</p>
  {:else if name === "changes"}
    {#if change}
      <p>
        {change.is_offer ? "The new target is" : "This week's target is"}
        {by
          ? `${showKcal(Math.abs(by))} ${by > 0 ? "more" : "less"} than`
          : "the same as"}
        the one before.
      </p>
      {#if reasons.length}
        <ul>
          {#each reasons as reason (reason)}
            <li>{reason}</li>
          {/each}
        </ul>
      {/if}
    {:else}
      <p>This needs two weekly targets, to compare them.</p>
    {/if}
  {:else}
    {#if weeks_since !== null}
      <p>It's been {showCount(weeks_since, "week")} since your last break.</p>
    {:else if !calendar.breaks.length}
      <p>You haven't had or planned a break.</p>
    {/if}
    {@render breaks()}
  {/if}
</section>
