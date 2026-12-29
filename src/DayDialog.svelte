<script module lang="ts">
const EVERYTHING = "everything";
</script>

<script lang="ts">
import { onDestroy, tick, untrack } from "svelte";
import { boxesFor, type Editing } from "./boxes";
import { hold } from "./busy";
import Choices from "./Choices.svelte";
import { addDays, type Day, FIRST_DAY, showDay, today } from "./days";
import { detailsOf, everythingOn, inTitle, partsOf } from "./describe";
import EntryForm from "./EntryForm.svelte";
import Figures from "./Figures.svelte";
import type { Model } from "./model";
import { showList } from "./numbers";
import { type Days, NOTHING, type Rename, type Settings } from "./records";
import { areRenamed } from "./scales";
import { removeDay, saveDays } from "./storage";
import { wide } from "./wide";

type Props = {
  editing: Editing;
  /** Whether they can choose the day here. */
  choose?: boolean;
  /** Whether it stays on the page, instead of opening over it. */
  beside?: boolean;
  days: Days;
  renamed_scales: readonly Rename[];
  settings: Settings;
  model: Model;
  /** Resolves once `days` has what was saved. */
  onchanged: () => Promise<void>;
  /** What was done, if anything. It's only announced if it's shown after this closes. */
  onclose: (done: string) => void;
  /** Moves focus back to what's beside it. */
  onleave?: () => void;
};
let {
  editing = $bindable(),
  choose = false,
  beside = false,
  days,
  renamed_scales,
  settings,
  model,
  onchanged,
  onclose,
  onleave,
}: Props = $props();
const id = $props.id();
const now = today();

let dialog: HTMLDialogElement;
let more = $state(false);
let removing = $state(false);
let part = $state<string | null>(EVERYTHING);
let problem = $state("");
/** What was done, if it's still open after that. */
let status = $state("");
let done = "";
let form = $state<EntryForm>();
/** The day they want to go to, if there's something here that isn't saved. */
let leaving = $state<Day | null>(null);
let question = $state<HTMLElement>();
let keep = $state<HTMLButtonElement>();
let ask = $state<HTMLButtonElement>();

const on = $derived(editing.on);
/** What's in the date box, which can be half typed. Only a day it can open is `on`. */
let picked = $derived(editing.on);
const logged = $derived(days.get(on) ?? NOTHING);
const details = $derived(more ? [] : detailsOf(logged, settings));
const parts = $derived(partsOf(logged, settings));
const going = $derived(
  parts.filter(({ name }) => part === EVERYTHING || name === part),
);
/** The boxes they'd typed in before they chose this day. */
let carried = $state.raw<string[]>([]);
/** What's saved on this day, but hidden by what they typed before they chose it. */
const covered = $derived(
  everythingOn(logged, settings).filter(({ change }) =>
    boxesFor(change).some((box) => carried.includes(box) && box in editing.typed),
  ),
);
// A saved day can be after today, if they've flown west since.
const isPossible = (day: string) => day >= FIRST_DAY && day <= now;
const possible = $derived(!choose || isPossible(picked));

// svelte-ignore state_referenced_locally
let renamed = renamed_scales;
$effect.pre(() => {
  const names = renamed_scales;
  untrack(() => {
    // What they chose to remove has its scale's old name, which can be another's now.
    if (removing && part !== EVERYTHING && areRenamed(renamed, names)) {
      part = null;
      problem = "A scale has a new name now. Choose what to remove again.";
    }
  });
  renamed = names;
});

// The desktop layout has room for everything, and its table shows it.
$effect.pre(() => {
  if (wide.current && !more) more = true;
});

// It's the same form either way, so changing the window's size doesn't lose anything.
$effect(() => {
  const focused = document.activeElement;
  if (dialog.open) dialog.close();
  // Unlike show(), this leaves focus where it is.
  if (beside) dialog.open = true;
  else dialog.showModal();
  if (focused instanceof HTMLElement && dialog.contains(focused)) focused.focus();
});
$effect(() => (beside ? undefined : hold()));
// What's typed beside the table stays while they look at another page.
onDestroy(() => {
  if (!beside) editing.typed = {};
});

/** It can also have closed to open again the other way. */
function closed() {
  if (!dialog.open) onclose(done);
}

/** Opens another day, if there's nothing here that would be lost. */
export async function go(day: Day): Promise<boolean> {
  if (day !== on && form?.isTyping()) {
    leaving = day;
    await tick();
    question?.focus();
    return false;
  }
  if (day !== on) open(day);
  return true;
}
export const focus = () => form?.start();

function open(day: Day) {
  form?.clear();
  leaving = null;
  removing = false;
  problem = "";
  status = "";
  carried = [];
  editing.on = day;
}

async function leave(day: Day) {
  open(day);
  await tick();
  focus();
}

async function stay() {
  leaving = null;
  await tick();
  focus();
}

function pick(day: string) {
  picked = day;
  if (!isPossible(day)) return;
  editing.on = day;
  carried = form?.isTyping() ? Object.keys(editing.typed) : [];
}

async function useSaved() {
  form?.clear(covered.flatMap(({ change }) => boxesFor(change)));
  carried = [];
  await tick();
  focus();
}

async function changed(what: string) {
  await onchanged();
  leaving = null;
  done = `${what} ${showDay(on, now)}.`;
}

function moveOn(isSaved: boolean) {
  carried = [];
  editing.on = addDays(on, 1);
  status = `${isSaved ? `${done} ` : ""}This is ${showDay(on, now)}.`;
}

async function askToRemove() {
  status = "";
  part = EVERYTHING;
  removing = true;
  await tick();
  keep?.focus();
}

async function keepIt() {
  removing = false;
  problem = "";
  await tick();
  ask?.focus();
}

async function remove() {
  const chosen = parts.find(({ name }) => name === part);
  if (!chosen && part !== EVERYTHING) {
    problem = "Choose what to remove.";
    return;
  }
  try {
    await (chosen
      ? saveDays(new Map([[on, chosen.change]]), renamed_scales)
      : removeDay(on));
  } catch {
    problem = "This couldn't be removed.";
    return;
  }
  await changed(chosen ? `Removed ${chosen.name} from` : "Removed");
  // Saving what's still typed would put it back.
  for (const box of boxesFor(chosen?.change ?? {})) delete editing.typed[box];
  if (beside || (chosen && form?.isTyping())) {
    await keepIt();
    // There's nothing left to remove.
    if (!ask) focus();
    status = done;
  } else dialog.close();
}

function finish() {
  if (beside) status = done;
  else dialog.close();
}
</script>

<dialog
  class={{ card: beside }}
  bind:this={dialog}
  aria-labelledby="{id}-title"
  onclose={closed}
  onkeydown={(event) => {
    if (beside && event.key === "Escape") onleave?.();
  }}
>
  {#if !choose}
    <h2 id="{id}-title">
      {showDay(on, now)}
    </h2>
  {:else}
    <h2 id="{id}-title"><label for="{id}-day">Another day</label></h2>
    <div class="field">
      <div class="box">
        <input
          id="{id}-day"
          type="date"
          min={FIRST_DAY}
          max={now}
          disabled={removing}
          bind:value={() => picked, pick}
          oninput={() => {
            status = "";
          }}
          aria-describedby="{id}-limits"
        >
      </div>
    </div>
  {/if}
  <p id="{id}-limits" class="problem" role="status">
    {#if !possible}
      Choose a day from 1950 up to today.
    {/if}
  </p>
  <p class="status" role="status">{status}</p>
  {#if leaving}
    <section
      class="question"
      aria-labelledby="{id}-leaving"
      tabindex="-1"
      bind:this={question}
    >
      <p id="{id}-leaving">What you typed for {showDay(on, now)} isn't saved.</p>
      <div class="buttons">
        <button type="button" onclick={stay}>Go back</button>
        <button type="button" class="quiet" onclick={() => leaving && leave(leaving)}>
          Open {showDay(leaving, now)} without saving
        </button>
      </div>
    </section>
  {/if}
  {#if removing}
    {#if parts.length > 1 || part !== EVERYTHING}
      <Choices
        label="What to remove"
        options={[EVERYTHING, ...parts.map(({ name }) => name)].map((value) => ({
          value,
          label: inTitle(value),
        }))}
        bind:value={part}
      />
    {/if}
    {#if part}
      <p>Remove {part} logged for {showDay(on, now)}?</p>
      <Figures
        rows={going.map(({ name, value }) => ({ name: inTitle(name), value }))}
      />
    {/if}
    <div class="buttons">
      <button type="button" onclick={remove}>Remove</button>
      <button type="button" class="quiet" bind:this={keep} onclick={keepIt}>
        Keep it
      </button>
    </div>
    <p role="status">{problem}</p>
  {/if}
  <!-- Hidden, so it still has what they typed if the date is only half typed. -->
  <div hidden={removing || !possible}>
    <div class={{ question: covered.length }}>
      <p role="status">
        {#if covered.length}
          {showDay(on, now)}
          already has
          {showList(covered.map(({ name, value }) => `${name} (${value})`))}. What
          you've typed would replace {covered.length === 1 ? "it" : "them"}.
        {/if}
      </p>
      {#if covered.length}
        <div class="buttons">
          <button type="button" class="quiet" onclick={useSaved}>
            Use what's saved
          </button>
        </div>
      {/if}
    </div>
    <EntryForm
      bind:this={form}
      weightLabel="Weight"
      weightOn={on}
      kcalLabel="Calories"
      kcalOn={on}
      {days}
      {renamed_scales}
      {settings}
      {model}
      bind:typed={editing.typed}
      bind:more
      refresh={onchanged}
      onsaved={() => changed("Saved")}
      ondone={finish}
      onnext={on < now ? moveOn : undefined}
    >
      {#snippet extra()}
        {#if more && days.has(on)}
          <button type="button" class="quiet" bind:this={ask} onclick={askToRemove}>
            Remove
          </button>
        {/if}
      {/snippet}
    </EntryForm>
  </div>
  {#if possible && !removing && details.length}
    <section class="details" aria-labelledby="{id}-details">
      <h3 id="{id}-details">Also on this day</h3>
      <dl>
        {#each details as { name, value } (name)}
          <div>
            <dt>{inTitle(name)}</dt>
            <dd>{value}</dd>
          </div>
        {/each}
      </dl>
      <p class="hint">Use More to change or remove these.</p>
    </section>
  {/if}
  {#if !beside}
    <button type="button" class="quiet close" onclick={() => dialog.close()}>
      Close
    </button>
  {/if}
</dialog>
