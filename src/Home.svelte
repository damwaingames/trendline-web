<script lang="ts">
import { onMount, tick } from "svelte";
import { aDay, fibreRow, isVaried } from "./basis";
import type { Editing, Typed } from "./boxes";
import Chart from "./Chart.svelte";
import { BREAK_BY } from "./calendar";
import DayDialog from "./DayDialog.svelte";
import { addDays, type Day, showDay, today } from "./days";
import EntryForm from "./EntryForm.svelte";
import Extra from "./Extra.svelte";
import Figures from "./Figures.svelte";
import Goals from "./Goals.svelte";
import { isExtra } from "./home";
import Install from "./Install.svelte";
import { wayToInstall } from "./install.svelte";
import { breaksToAsk } from "./likely";
import MacroList from "./MacroList.svelte";
import { hasBody } from "./measured";
import type { Model } from "./model";
import { showKcal, showNumber } from "./numbers";
import type {
  Calendar,
  ChartName,
  Chosen,
  Days,
  HomeItem,
  Rename,
  Settings,
  Week,
} from "./records";
import { saveCalendar, saveWeek, stopSuggestingInstall } from "./storage";
import Tdee from "./Tdee.svelte";
import { breakNews, explain, findTargets, looksSame, thisWeek } from "./targets";
import { roomBeside, wide } from "./wide";

type Props = {
  days: Days;
  settings: Settings;
  weeks: readonly Week[];
  calendar: Calendar;
  renamed_scales: readonly Rename[];
  home: Chosen;
  last_backup: Day | null;
  suggest_install: boolean;
  model: Model;
  /** The day it's showing, and what's typed for it that isn't saved. */
  now: Day;
  typed: Typed;
  /** Another day, and what's typed for that. */
  editing: Editing;
  onchanged: () => Promise<void>;
  /** Opens one on the page for charts. */
  onchart: (name: ChartName) => void;
};
let {
  days,
  settings,
  weeks,
  calendar,
  renamed_scales,
  home,
  last_backup,
  suggest_install,
  model,
  now = $bindable(),
  typed = $bindable(),
  editing = $bindable(),
  onchanged,
  onchart,
}: Props = $props();
const id = $props.id();

/** Enough to tell that they're staying, and that there's something to lose. */
const DAYS_BEFORE_INSTALL = 3;
const way = $derived(
  suggest_install && days.size >= DAYS_BEFORE_INSTALL ? wayToInstall() : null,
);
let backup = $state<HTMLElement>();
let front: HTMLElement;
async function hideInstall() {
  await stopSuggestingInstall();
  await onchanged();
}

async function turnDown({ currentTarget }: { currentTarget: HTMLElement }) {
  const near = currentTarget.closest(".card") ?? front;
  const heading = near.querySelector<HTMLElement>("h2[tabindex]");
  await saveCalendar((calendar) => ({ ...calendar, turned_down: today() }));
  await onchanged();
  // The button they pressed has gone.
  heading?.focus();
}

let another = $state(false);
let status = $state("");
type Offered = "offer" | "update";
/** About accepting something, which only makes sense until the next day. */
let accepting = $state<{ on: Day; says: string; what?: Offered }>({ on: "", says: "" });
let said = $state<HTMLElement>();

let entry = $state<EntryForm>();
/** Goes to the box for today's weight. */
export const log = () => entry?.start();
const yesterday = $derived(addDays(now, -1));
const trend = $derived(model.trend(days, settings.guess_kcal));
const records = $derived({ settings, days, weeks, calendar, renamed_scales, home });
const about = $derived({ records, trend, model, now });
const targets = $derived(findTargets(model, records, trend, now));
const rest = $derived(breakNews(model, records, trend, now));
/** Only the newest can change when one's suggested. */
const mayHaveHad = $derived.by(() => {
  if (rest?.is !== "due") return false;
  const newest = breaksToAsk(records, trend, now).at(-1);
  const last = calendar.breaks.at(-1);
  return Boolean(newest && (!last || newest.last > last.last));
});
const offer = $derived(targets.kind === "ready" ? targets.offer : null);
const eats_more = $derived(targets.kind === "ready" && targets.eats_more_unlogged);
const accepted = $derived(targets.kind === "ready" ? targets.accepted : null);
const update = $derived(targets.kind === "ready" ? targets.update : null);

/** What it asks is above the graph there, so there's less room beside it. */
const crowded = $derived(
  roomBeside.current && Boolean(offer || update || rest?.is === "due"),
);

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
  {#if targets.kind === "ready"}
    <MacroList {week} {model} {settings} basis={targets.basis} {trend} {now} />
  {/if}
{/snippet}

{#snippet daily(week: Week)}
  {const [, number, unit] = $derived(/^(\S+) (.*)$/.exec(aDay(week)) ?? [])}
  <p class="figure">{number} <span class="unit">{unit}</span></p>
{/snippet}

{#snippet suggestion()}
  {#if rest?.is === "due"}
    <section class="question" aria-labelledby="{id}-break">
      <p id="{id}-break">
        That's {rest.weeks} weeks of losing weight without a break, as far as trendline
        knows.
        {rest.weeks < BREAK_BY
          ? `You could plan two weeks at your TDEE before week ${BREAK_BY}.`
          : `It suggests two weeks at your TDEE before week ${BREAK_BY}, so you could take them now.`}
      </p>
      {#if mayHaveHad}
        <p>
          You may have had one already.
          <a href="#plan">Check the dates</a>
        </p>
      {/if}
      <div class="buttons">
        <a class="button quiet" href="#plan">Plan a break</a>
        <button type="button" class="quiet" onclick={turnDown}>No break for now</button>
      </div>
    </section>
  {/if}
{/snippet}

{#snippet breaks()}
  {#if rest?.is === "on"}
    <p>You're on a break until {showDay(rest.last, now)}.</p>
  {:else if rest?.is === "planned"}
    <p>
      Your next break is from {showDay(rest.first, now)} to {showDay(rest.last, now)}.
    </p>
  {:else if !wide.current}
    {@render suggestion()}
  {/if}
  {#if calendar.day_types.length || calendar.breaks.length}
    <p class="links narrow"><a href="#plan">Day types and breaks</a></p>
  {/if}
{/snippet}

{#snippet item(name: HomeItem, large: boolean)}
  {#if isExtra(name)}
    <Extra {name} {about} {targets} {large} {breaks} />
  {:else}
    <Chart
      {name}
      {about}
      {eats_more}
      {large}
      onopen={large ? undefined : () => onchart(name)}
    />
  {/if}
{/snippet}

{#snippet lastBackup()}
  <p class="links backup" tabindex="-1" bind:this={backup}>
    <span
      >{last_backup
        ? `Last backup: ${showDay(last_backup, now)}`
        : "No backup yet"}</span
    >
    <a href="#backup">Back up</a>
  </p>
{/snippet}

{#snippet goals()}
  {#if "basis" in targets && targets.basis}
    <Goals {settings} basis={targets.basis} />
  {/if}
{/snippet}

{#snippet says(what: Offered)}
  {#if accepting.on === now && accepting.what === what && accepting.says}
    <p tabindex="-1" class="said" bind:this={said}>{accepting.says}</p>
  {/if}
{/snippet}

{#snippet newer()}
  {#if update}
    <section class="question" aria-labelledby="{id}-update">
      <p id="{id}-update">
        {#if !accepted?.macros && !accepted?.fibre_g}
          You can have these with this week's target too:
        {:else if accepted.macros &&
          !accepted.macros.carbs &&
          update.macros?.carbs?.style === "UK/EU"}
          Carbs now allow for fibre. With that, and what you've set or logged since,
          these would be:
        {:else}
          With what you've set or logged since, these would be:
        {/if}
      </p>
      {@render macros(update)}
      <button type="button" class="quiet" onclick={() => pressAccept(update, "update")}>
        Use these this week
      </button>
    </section>
  {/if}
  {@render says("update")}
{/snippet}

<div class={["front", { peeks: home.length > 1 }]} bind:this={front}>
  <section class="card log" aria-label="Log">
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
    <div class="links narrow">
      <button
        type="button"
        class="quiet"
        onclick={() => {
          status = "";
          if (!Object.keys(editing.typed).length) editing.on = today();
          another = true;
        }}
      >
        Another day
      </button>
      <a href="#days">Logged days</a>
      <a href="#charts">Charts</a>
      {#if hasBody(days)}
        <a href="#body">Body</a>
      {/if}
    </div>
    <p class="status" role="status">{status}</p>
    {#if wide.current}
      {@render lastBackup()}
    {/if}
  </section>

  {#if offer}
    <section class="card offer" aria-labelledby="{id}-offer">
      <div>
        <h2 id="{id}-offer" tabindex="-1">
          {accepted ? "New weekly target" : "Your first weekly target"}
        </h2>
        {@render daily(offer)}
      </div>
      <div class="why">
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
      </div>
      {@render macros(offer)}
      <button type="button" onclick={() => pressAccept(offer, "offer")}>Accept</button>
      {#if !accepted && !home.includes("breaks")}
        {@render breaks()}
      {/if}
    </section>
  {/if}
  {@render says("offer")}
  {#if wide.current}
    {@render newer()}
    {@render suggestion()}
  {/if}

  <div class="middle">
    <div class="first">
      {@render item(home[0], true)}
    </div>

    <div class="beside">
      {#if !crowded}
        {@render goals()}
      {/if}

      {#if !offer || accepted}
        <section class="card" aria-labelledby="{id}-target">
          <h2 id="{id}-target" tabindex="-1">This week's target</h2>
          {#if targets.kind === "supervised"}
            <p class="figure">
              {showNumber(targets.kcal)} <span class="unit">kcal a day</span>
            </p>
            <p>This is from your care team. The app doesn't set any of its own.</p>
          {:else if targets.kind === "waiting"}
            <p>
              The first one can start on
              <strong>{showDay(targets.until, now)}</strong> if you keep logging weight
              and food. That's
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
            {@render daily(accepted)}
            {#if current?.kcal &&
              (isVaried(accepted) || current.kcal !== accepted.kcal)}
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
            {#if !wide.current}
              {@render newer()}
            {/if}
          {/if}
          {#if targets.kind !== "supervised" && !home.includes("breaks")}
            {@render breaks()}
          {/if}
        </section>
      {/if}

      {#if !home.includes("tdee") || (wide.current && home[0] !== "tdee")}
        <section class="card tdee" aria-labelledby="{id}-tdee">
          <h2 id="{id}-tdee">TDEE</h2>
          <Tdee {about} {eats_more} large={false} />
        </section>
      {/if}
    </div>
  </div>
</div>

<div class="rest">
  {#if crowded}
    {@render goals()}
  {/if}
  {#each home.slice(1) as each (each)}
    {@render item(each, false)}
  {/each}
</div>

{#if way}
  <Install {way} onhide={hideInstall} ongone={() => backup?.focus()} />
{/if}

{#if !wide.current}
  {@render lastBackup()}
{/if}

{#if another}
  <DayDialog
    bind:editing
    choose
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
