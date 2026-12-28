<script lang="ts">
import { onMount, tick } from "svelte";
import { aDay, fibreRow, isVaried } from "./basis";
import type { Typed } from "./boxes";
import DayDialog from "./DayDialog.svelte";
import { addDays, type Day, showDay, today } from "./days";
import EntryForm from "./EntryForm.svelte";
import Figures from "./Figures.svelte";
import Goals from "./Goals.svelte";
import Graph from "./Graph.svelte";
import Install from "./Install.svelte";
import { wayToInstall } from "./install.svelte";
import MacroList from "./MacroList.svelte";
import { hasBody } from "./measured";
import type { Model } from "./model";
import { KG_PER, showKcal, showNumber } from "./numbers";
import type { Calendar, Days, Rename, Settings, Week } from "./records";
import { saveCalendar, saveWeek, stopSuggestingInstall } from "./storage";
import {
  breakNews,
  explain,
  findTargets,
  findWait,
  looksSame,
  thisWeek,
} from "./targets";

type Props = {
  days: Days;
  settings: Settings;
  weeks: readonly Week[];
  calendar: Calendar;
  renamed_scales: readonly Rename[];
  last_backup: Day | null;
  suggest_install: boolean;
  model: Model;
  /** The day it's showing, and what's typed for it that isn't saved. */
  now: Day;
  typed: Typed;
  onchanged: () => Promise<void>;
};
let {
  days,
  settings,
  weeks,
  calendar,
  renamed_scales,
  last_backup,
  suggest_install,
  model,
  now = $bindable(),
  typed = $bindable(),
  onchanged,
}: Props = $props();
const id = $props.id();

/** Enough to tell that they're staying, and that there's something to lose. */
const DAYS_BEFORE_INSTALL = 3;
const way = $derived(
  suggest_install && days.size >= DAYS_BEFORE_INSTALL ? wayToInstall() : null,
);
let backup: HTMLElement;
async function hideInstall() {
  await stopSuggestingInstall();
  await onchanged();
}

/** The headings of the cards for a target that's to come, and for this week's. */
let headings = $state<{ offer?: HTMLElement; target?: HTMLElement }>({});
async function turnDown() {
  await saveCalendar((calendar) => ({ ...calendar, turned_down: today() }));
  await onchanged();
  // The button they pressed has gone.
  (headings.target ?? headings.offer)?.focus();
}

let another = $state(false);
let status = $state("");
type Offered = "offer" | "update";
/** About accepting something, which only makes sense until the next day. */
let accepting = $state<{ on: Day; says: string; what?: Offered }>({ on: "", says: "" });
let said = $state<HTMLElement>();

let entry = $state<EntryForm>();
const yesterday = $derived(addDays(now, -1));
const trend = $derived(model.trend(days, settings.guess_kcal));
const latest = $derived(trend.at(-1));
const tdee = $derived(model.tdee(trend, days, settings.guess_kcal));
const wait = $derived(findWait(settings, days, now));
const records = $derived({ settings, days, weeks, calendar, renamed_scales });
const targets = $derived(findTargets(model, records, trend, now));
const rest = $derived(breakNews(model, records, trend, now));
const offer = $derived(targets.kind === "ready" ? targets.offer : null);
const accepted = $derived(targets.kind === "ready" ? targets.accepted : null);
const update = $derived(targets.kind === "ready" ? targets.update : null);

function movedOn(): boolean {
  const before = now;
  now = today();
  return now !== before;
}

/** Not under someone's fingers, as the day is part of what they're filling in. */
function comeBack() {
  if (document.visibilityState === "visible" && !entry?.isTyping()) movedOn();
}
onMount(comeBack);

/** Only what they can see, in case it's a new day or another tab has changed something. */
async function accept(seen: Week, what: Offered): Promise<string> {
  await onchanged();
  if (now !== today() && entry?.isTyping()) {
    return "It's a new day. Save or clear what you've typed above, then come back.";
  }
  movedOn();
  await tick();
  const found = what === "offer" ? offer : update;
  if (!found) return "There's nothing to accept any more.";
  if (!looksSame(model, found, seen, settings.unit)) {
    return "This has changed since you opened it. Check it, then accept it.";
  }
  try {
    await saveWeek(found, now);
  } catch {
    return "This couldn't be saved. Try again.";
  }
  await onchanged();
  return what === "offer"
    ? `Accepted: ${aDay(seen)}.`
    : "Updated: your calories for this week are the same.";
}

const current = $derived(
  accepted && thisWeek(model, calendar, accepted, now).find(({ date }) => date === now),
);

let busy = false;
async function pressAccept(seen: Week, what: Offered) {
  if (busy) return;
  busy = true;
  accepting = { says: await accept(seen, what), on: now, what };
  await tick();
  // The button they pressed may have gone.
  said?.focus();
  busy = false;
}
</script>

<svelte:document onvisibilitychange={comeBack} />

{#snippet macros(week: Week)}
  <MacroList {week} {model} unit={settings.unit} first={trend[0]?.date ?? now} {now} />
{/snippet}

{#snippet breaks()}
  {#if rest?.is === "on"}
    <p>You're on a break until {showDay(rest.last, now)}.</p>
  {:else if rest?.is === "planned"}
    <p>
      Your next break is from {showDay(rest.first, now)} to {showDay(rest.last, now)}.
    </p>
  {:else if rest?.is === "due"}
    <section class="question" aria-labelledby="{id}-break">
      <p id="{id}-break">
        That's {rest.weeks} weeks of losing weight without a break, as far as trendline
        knows. You could take two weeks at your TDEE.
      </p>
      <div class="buttons">
        <a class="button quiet" href="#plan">Plan a break</a>
        <button type="button" class="quiet" onclick={turnDown}>No break for now</button>
      </div>
    </section>
  {/if}
  {#if calendar.day_types.length || calendar.breaks.length}
    <p class="links"><a href="#plan">Day types and breaks</a></p>
  {/if}
{/snippet}

{#snippet says(what: Offered)}
  {#if accepting.on === now && accepting.what === what && accepting.says}
    <p tabindex="-1" class="said" bind:this={said}>{accepting.says}</p>
  {/if}
{/snippet}

<section class="card" aria-label="Log">
  <EntryForm
    bind:this={entry}
    weightLabel="Weight today, {showDay(now, now)}"
    weightOn={now}
    kcalLabel="Calories yesterday, {showDay(yesterday, now)}"
    kcalOn={yesterday}
    weighed=" today"
    eaten=" yesterday"
    {days}
    {renamed_scales}
    {settings}
    {model}
    {movedOn}
    bind:typed
    shrinks
    refresh={onchanged}
    onsaved={onchanged}
  />
  <div class="links">
    <button
      type="button"
      class="quiet"
      onclick={() => {
        status = "";
        another = true;
      }}
    >
      Another day
    </button>
    <a href="#days">Logged days</a>
    {#if hasBody(days)}
      <a href="#body">Body</a>
    {/if}
  </div>
  <p class="status" role="status">{status}</p>
</section>

{#if offer}
  <section class="card" aria-labelledby="{id}-offer">
    <h2 id="{id}-offer" tabindex="-1" bind:this={headings.offer}>
      {accepted ? "New weekly target" : "Your first weekly target"}
    </h2>
    <p class="figure">{aDay(offer)}</p>
    {#if accepted}
      <p>
        {accepted.kcal === offer.kcal
          ? `That's the same ${isVaried(accepted) || isVaried(offer) ? "average " : ""}as now.`
          : `It's ${showKcal(accepted.kcal)} now, and stays that until you accept this.`}
      </p>
    {/if}
    {#each explain(offer, settings.unit) as text (text)}
      <p>{text}</p>
    {/each}
    <p>
      {offer.start < offer.since
        ? `This is for the rest of the week, up to ${showDay(addDays(offer.start, 6), now)}. The days before today keep the target they had.`
        : `This is from ${showDay(offer.start, now)} to ${showDay(addDays(offer.start, 6), now)}.`}
    </p>
    {@render macros(offer)}
    <button type="button" onclick={() => pressAccept(offer, "offer")}>Accept</button>
    {#if !accepted}
      {@render breaks()}
    {/if}
  </section>
{/if}
{@render says("offer")}

<section class="card" aria-labelledby="{id}-trend">
  <h2 id="{id}-trend">Trend weight</h2>
  {#if latest}
    <p class="figure large">
      {showNumber(latest.trend_kg / KG_PER[settings.unit], 1)}
      <span>{settings.unit}</span>
    </p>
    {#if latest.date !== now}
      <p>Your last weigh-in was on {showDay(latest.date, now)}.</p>
    {/if}
    {#if trend.length > 1}
      <Graph {trend} unit={settings.unit} {now} />
    {/if}
  {:else}
    <p>This needs at least one weigh-in.</p>
  {/if}
</section>

{#if "basis" in targets && targets.basis}
  <Goals {settings} basis={targets.basis} />
{/if}

{#if !offer || accepted}
  <section class="card" aria-labelledby="{id}-target">
    <h2 id="{id}-target" tabindex="-1" bind:this={headings.target}>
      This week's target
    </h2>
    {#if targets.kind === "supervised"}
      <p class="figure">{showKcal(targets.kcal)} a day</p>
      <p>This is from your care team. The app doesn't set any of its own.</p>
    {:else if targets.kind === "waiting"}
      <p>
        The first one can start on <strong>{showDay(targets.until, now)}</strong> if you
        keep logging weight and food. That's
        {targets.days === 1 ? "1 day" : `${targets.days} days`} from now.
      </p>
      <p>
        If you know roughly what you burn a day, add it in
        <a href="#settings">settings</a>
        and there's no wait.
      </p>
      {#if settings.macros.fibre_g}
        <Figures rows={[fibreRow(settings.macros.fibre_g)]} />
      {/if}
    {:else if targets.kind === "no weight"}
      <p>This needs at least one weigh-in.</p>
    {:else if accepted}
      <p class="figure">{aDay(accepted)}</p>
      {#if current?.kcal && (isVaried(accepted) || current.kcal !== accepted.kcal)}
        <p>
          <strong>Today: {showKcal(current.kcal)}</strong>{current.given_as &&
            `, ${current.given_as}`}.
        </p>
      {/if}
      {#if offer}
        <p>There's a new one to accept above.</p>
      {:else}
        {#each explain(accepted, settings.unit) as text (text)}
          <p>{text}</p>
        {/each}
        {#if targets.next_due}
          <p>The next one is due on {showDay(targets.next_due, now)}.</p>
        {/if}
      {/if}
      {@render macros(accepted)}
      {#if update}
        <section class="question" aria-labelledby="{id}-update">
          <p id="{id}-update">
            {accepted.macros || accepted.fibre_g
              ? "With what you've set or logged since, these would be:"
              : "You can have these with this week's target too:"}
          </p>
          {@render macros(update)}
          <button
            type="button"
            class="quiet"
            onclick={() => pressAccept(update, "update")}
          >
            Use these this week
          </button>
        </section>
      {/if}
      {@render says("update")}
    {/if}
    {#if targets.kind !== "supervised"}
      {@render breaks()}
    {/if}
  </section>
{/if}

<section class="card" aria-labelledby="{id}-tdee">
  <h2 id="{id}-tdee">TDEE</h2>
  {#if wait}
    <p>
      TDEE is the calories you burn in a day. It needs three weeks of weight and food,
      because until then it mostly follows what you've been eating.
    </p>
    {#if tdee}
      <p>
        So far, it's likely between {showNumber(tdee.low)} and {showKcal(tdee.high)}.
      </p>
    {/if}
  {:else if tdee}
    <p class="figure">{showKcal(tdee.kcal)}</p>
    <p>
      That's roughly what you burn in a day. It's likely between
      {showNumber(tdee.low)} and {showKcal(tdee.high)}.
    </p>
    {#if tdee.mostly_guess}
      <p>This is still mostly a guess. Logging your food on more days will help.</p>
    {/if}
    {#if targets.kind === "ready" && targets.eats_more_unlogged}
      <p>
        On days you don't log, you seem to eat more or move less. Logging them would
        make this more accurate. Rough figures are fine if they aren't usually too low.
      </p>
    {/if}
  {:else}
    <p>
      This is roughly what you burn in a day. It needs
      {trend.length ? "some food logged" : "at least one weigh-in"}.
    </p>
  {/if}
</section>

{#if way}
  <Install {way} onhide={hideInstall} ongone={() => backup.focus()} />
{/if}

<p class="links" tabindex="-1" bind:this={backup}>
  <span
    >{last_backup ? `Last backup: ${showDay(last_backup, now)}` : "No backup yet"}</span
  >
  <a href="#backup">Back up</a>
</p>

{#if another}
  <DayDialog
    day={null}
    {days}
    {renamed_scales}
    {settings}
    {model}
    {onchanged}
    onclose={(done) => {
      another = false;
      status = done;
    }}
  />
{/if}
