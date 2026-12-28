<script module lang="ts">
const EVERYTHING = "everything";
</script>

<script lang="ts">
import { onMount, tick, untrack } from "svelte";
import { boxesFor, changeUnits, renameBoxes, type Typed } from "./boxes";
import { hold } from "./busy";
import Choices from "./Choices.svelte";
import { addDays, type Day, FIRST_DAY, showDay, today } from "./days";
import { detailsOf, inTitle, partsOf } from "./describe";
import EntryForm from "./EntryForm.svelte";
import type { Model } from "./model";
import { type Days, NOTHING, type Rename, type Settings } from "./records";
import { areRenamed, renamesSince } from "./scales";
import { removeDay, saveDays } from "./storage";

type Props = {
  /** The day to open, or null to choose one. */
  day: Day | null;
  days: Days;
  renamed_scales: readonly Rename[];
  settings: Settings;
  model: Model;
  /** Resolves once `days` has what was saved. */
  onchanged: () => Promise<void>;
  /** What was done, if anything. It's only announced if it's shown after this closes. */
  onclose: (done: string) => void;
};
let { day, days, renamed_scales, settings, model, onchanged, onclose }: Props =
  $props();
const id = $props.id();
const now = today();

let dialog: HTMLDialogElement;
// It can move on from the day it opened with.
// svelte-ignore state_referenced_locally
let on = $state(day ?? now);
let typed = $state<Typed>({});
let more = $state(false);
let removing = $state(false);
let part = $state<string | null>(EVERYTHING);
let problem = $state("");
/** What was done, if it's still open after that. */
let status = $state("");
let done = "";
let form = $state<EntryForm>();
let keep = $state<HTMLButtonElement>();
let ask = $state<HTMLButtonElement>();

const logged = $derived(days.get(on) ?? NOTHING);
const details = $derived(more ? [] : detailsOf(logged, settings));
const parts = $derived(partsOf(logged));
// A saved day can be after today, if they've flown west since.
const possible = $derived(day !== null || (on >= FIRST_DAY && on <= now));

// svelte-ignore state_referenced_locally
let [units, renamed] = [settings, renamed_scales];
// Another tab can change the units, or a scale's name, while this is open.
$effect.pre(() => {
  const [next, names] = [settings, renamed_scales];
  untrack(() => {
    changeUnits(typed, units, next);
    renameBoxes(typed, renamesSince(renamed, names));
    // What they chose to remove has its scale's old name, which can be another's now.
    if (removing && part !== EVERYTHING && areRenamed(renamed, names)) {
      part = null;
      problem = "A scale has a new name now. Choose what to remove again.";
    }
  });
  [units, renamed] = [next, names];
});

onMount(() => {
  dialog.showModal();
  return hold();
});

async function changed(what: string) {
  await onchanged();
  done = `${what} ${showDay(on, now)}.`;
}

function moveOn(isSaved: boolean) {
  on = addDays(on, 1);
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
  for (const box of boxesFor(chosen?.change ?? {})) delete typed[box];
  if (chosen && form?.isTyping()) {
    await keepIt();
    status = done;
  } else dialog.close();
}
</script>

<dialog bind:this={dialog} aria-labelledby="{id}-title" onclose={() => onclose(done)}>
  {#if day}
    <h2 id="{id}-title">{showDay(on, now)}</h2>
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
          bind:value={on}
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
      bind:typed
      bind:more
      refresh={onchanged}
      onsaved={() => changed("Saved")}
      ondone={() => dialog.close()}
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
  <button type="button" class="quiet close" onclick={() => dialog.close()}>
    Close
  </button>
</dialog>
