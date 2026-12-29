<script lang="ts">
import { tick } from "svelte";
import { aDay, goalRows } from "./basis";
import { hold } from "./busy";
import { addDays, type Day, FIRST_DAY, isDay, showDay, today } from "./days";
import { changesFrom, missingFor, type Then, weekFor } from "./earlier";
import Field from "./Field.svelte";
import Figures from "./Figures.svelte";
import MacroList from "./MacroList.svelte";
import type { Model } from "./model";
import { showList } from "./numbers";
import type { Records } from "./records";
import { saveWeek } from "./storage";
import { type BreakNews, explain } from "./targets";

type Props = Records & { model: Model; onchanged: () => Promise<void> };
let { model, onchanged, ...records }: Props = $props();
const id = $props.id();
const now = today();
const { settings } = $derived(records);

let start = $state("");
let problem = $state<string>();
type Found = Then & { changes: string[]; says: string };
let found = $state.raw<Found | null>(null);
let done = $state("");
let form: HTMLFormElement;
let question = $state<HTMLElement>();
let said = $state<HTMLElement>();
$effect(() => (found ? hold() : undefined));

const show = (day: Day) => showDay(day, now);

/** "Sat 3 January and Mon 5 to Wed 7 January", as there can be 28 of them. */
function showDays(all: Day[]): string {
  const runs: { first: Day; last: Day }[] = [];
  for (const day of all) {
    const run = runs.at(-1);
    if (run && addDays(run.last, 1) === day) run.last = day;
    else runs.push({ first: day, last: day });
  }
  return showList(
    runs.map(({ first, last }) =>
      first === last ? show(first) : `${show(first)} to ${show(last)}`,
    ),
  );
}

function sayBreak(rest: BreakNews): string {
  if (rest.is === "due") {
    return `By then you'd been losing weight for ${rest.weeks} weeks without a break, as far as trendline knows.`;
  }
  const dates = `${show(rest.first)} to ${show(rest.last)}`;
  return rest.is === "on"
    ? `This is during your break, ${dates}.`
    : `Next break after that: ${dates}.`;
}

/** Why there can't be one from this day, or "". */
function refuse(day: Day): string {
  if (!isDay(day) || day < FIRST_DAY || day > now) {
    return "Choose a day from 1950 up to today.";
  }
  const missing = missingFor(records, day);
  if (!missing) return "";
  const needs = [
    missing.food.length && `food on ${showDays(missing.food)}`,
    missing.weight && `a weigh-in on ${show(addDays(day, -1))} or ${show(day)}`,
  ].filter((part) => typeof part === "string");
  return needs.length
    ? `Log these first: ${showList(needs)}.`
    : "By then you hadn't logged weight and food for three weeks. If you know roughly what you burn a day, add it in settings.";
}

const workOut = (day: Day, says = ""): Found | null => {
  const then = weekFor(model, records, day, now);
  return (
    then && { ...then, changes: changesFrom(model, records, then.week, now), says }
  );
};

async function submit(event: SubmitEvent) {
  event.preventDefault();
  found = null;
  done = "";
  await onchanged();
  problem = refuse(start) || undefined;
  if (!problem) found = workOut(start);
  await tick();
  if (found) question?.focus();
  else form.querySelector("input")?.focus();
}

async function save(asked: Found) {
  const { week, changes } = asked;
  await onchanged();
  const wrong = refuse(week.start);
  if (wrong) {
    found = null;
    problem = wrong;
    return;
  }
  // Another tab can have changed something it's worked out from, or what it replaces.
  const next = workOut(week.start);
  if (JSON.stringify([next?.week, next?.changes]) !== JSON.stringify([week, changes])) {
    found = next && {
      ...next,
      says: "This has changed since you worked it out. Check it, then accept it.",
    };
    return;
  }
  try {
    await saveWeek(week, now);
  } catch {
    found = { ...asked, says: "This couldn't be saved. Try again." };
    return;
  }
  await onchanged();
  found = null;
  done = `Accepted: ${aDay(week)}, from ${show(week.start)}.`;
}

let busy = false;
async function press(asked: Found) {
  if (busy) return;
  busy = true;
  await save(asked);
  await tick();
  (said ?? question ?? form.querySelector("input"))?.focus();
  busy = false;
}

async function cancel() {
  found = null;
  await tick();
  form.querySelector("input")?.focus();
}
</script>

<p>
  This works out the target for one week, as if you'd asked on its first day. If you
  accept it, it's saved with your other weekly targets.
</p>
<p>
  It only uses what you'd logged by then, but your goal, rate and floor are the ones in
  settings now. It also uses the breaks and day types you've set.
</p>
<p>
  To look at every week next to what you ate, with nothing saved, use
  <a href="#past">What trendline would have said</a>
  instead.
</p>

<section class="card" aria-label="Work out a past week">
  <form bind:this={form} onsubmit={submit} novalidate>
    <Field
      label="First day of the week"
      type="date"
      min={FIRST_DAY}
      max={now}
      hint="It needs food on each of the 28 days before."
      bind:problem
      bind:value={start}
    />
    <button type="submit" class={{ quiet: found }}>Work it out</button>
  </form>
</section>

{#if found}
  {const { week, trend, basis, rest, eats_more_unlogged, changes, says } =
    $derived(found)}
  {const goals = $derived(goalRows(settings, basis))}
  <section
    class="card"
    aria-labelledby="{id}-says {id}-week"
    aria-describedby="{id}-changes"
    tabindex="-1"
    bind:this={question}
  >
    {#if says}
      <p id="{id}-says"><strong>{says}</strong></p>
    {/if}
    <h2 id="{id}-week">{show(week.start)} to {show(addDays(week.start, 6))}</h2>
    <p class="figure">{aDay(week)}</p>
    {#each explain(week, settings.unit, addDays(week.start, 6) < now) as text (text)}
      <p>{text}</p>
    {/each}
    <MacroList {week} {model} {settings} {basis} {trend} {now} />
    {#if eats_more_unlogged}
      <p>On days you didn't log, you seemed to eat more or move less.</p>
    {/if}
    {#if rest}
      <p>{sayBreak(rest)}</p>
    {/if}
    {#if goals.length}
      <h3>Goals, from what you'd logged by then</h3>
      <Figures rows={goals} />
    {/if}
    <div id="{id}-changes">
      {#if changes.length}
        <p><strong>If you accept this:</strong></p>
        <ul>
          {#each changes as change (change)}
            <li>{change}</li>
          {/each}
        </ul>
      {:else}
        <p>Accepting this doesn't change any other week, or this week's target.</p>
      {/if}
    </div>
    <div class="buttons">
      <button type="button" onclick={() => found && press(found)}>Accept</button>
      <button type="button" class="quiet" onclick={cancel}>Cancel</button>
    </div>
  </section>
{:else if done}
  <p tabindex="-1" class="said" bind:this={said}>{done}</p>
{/if}
