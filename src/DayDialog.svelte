<script lang="ts">
import { onMount, tick } from "svelte";
import { hold } from "./busy";
import { type Day, FIRST_DAY, showDay, today } from "./days";
import EntryForm from "./EntryForm.svelte";
import type { Model } from "./model";
import type { Days, Settings, Typed } from "./records";
import { saveDays } from "./storage";

type Props = {
  /** The day to open, or null to choose one. */
  day: Day | null;
  days: Days;
  settings: Settings;
  model: Model;
  onchanged: (what: string) => Promise<void>;
  onclose: () => void;
};
let { day, days, settings, model, onchanged, onclose }: Props = $props();
const id = $props.id();
const now = today();

let dialog: HTMLDialogElement;
let chosen = $state(now);
let typed = $state<Typed>({});
let removing = $state(false);
let problem = $state("");
let keep = $state<HTMLButtonElement>();

const on = $derived(day ?? chosen);
// A saved day can be after today, if they've flown west since.
const possible = $derived(day !== null || (on >= FIRST_DAY && on <= now));

onMount(() => {
  dialog.showModal();
  return hold();
});

async function changed(what: string) {
  await onchanged(`${what} ${showDay(on, now)}.`);
  dialog.close();
}

async function askToRemove() {
  removing = true;
  await tick();
  keep?.focus();
}

async function remove() {
  try {
    await saveDays(new Map([[on, { weight_kg: null, kcal: null }]]));
  } catch {
    problem = "This couldn't be removed.";
    return;
  }
  await changed("Removed");
}
</script>

<dialog bind:this={dialog} aria-labelledby="{id}-title" {onclose}>
  <h2 id="{id}-title">{day ? showDay(day, now) : "Another day"}</h2>
  {#if !day}
    <div class="field">
      <label for="{id}-day">Day</label>
      <div class="box">
        <input
          id="{id}-day"
          type="date"
          min={FIRST_DAY}
          max={now}
          disabled={removing}
          bind:value={chosen}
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
  {#if removing}
    <p>Remove everything logged for {showDay(on, now)}?</p>
    <div class="buttons">
      <button type="button" onclick={remove}>Remove</button>
      <button
        type="button"
        class="quiet"
        bind:this={keep}
        onclick={() => {
          removing = false;
        }}
      >
        Keep it
      </button>
    </div>
    <p role="status">{problem}</p>
  {/if}
  <!-- Hidden, so it still has what they typed if the date is only half typed. -->
  <div hidden={removing || !possible}>
    <EntryForm
      weightLabel="Weight"
      weightOn={on}
      kcalLabel="Calories"
      kcalOn={on}
      {days}
      {settings}
      {model}
      bind:typed
      onsaved={() => changed("Saved")}
    >
      {#snippet extra()}
        {#if days.has(on)}
          <button type="button" class="quiet" onclick={askToRemove}>Remove</button>
        {/if}
      {/snippet}
    </EntryForm>
  </div>
  <button type="button" class="quiet close" onclick={() => dialog.close()}>
    Close
  </button>
</dialog>
