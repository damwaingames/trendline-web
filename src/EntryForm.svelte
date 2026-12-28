<script lang="ts">
import { type Snippet, tick } from "svelte";
import {
  type Box,
  boxesIn,
  isChanged,
  type Problems,
  readBoxes,
  type Sheet,
  type Typed,
  textIn,
} from "./boxes";
import { questions } from "./checks";
import type { Day } from "./days";
import Field from "./Field.svelte";
import MoreFields from "./MoreFields.svelte";
import type { Model } from "./model";
import { showKcal, showWeight } from "./numbers";
import type { Days, Settings } from "./records";
import { saveDays } from "./storage";

type Props = {
  weightLabel: string;
  weightOn: Day;
  kcalLabel: string;
  kcalOn: Day;
  /** What goes after the headings for everything else, if they aren't for one day. */
  weighed?: string;
  eaten?: string;
  days: Days;
  settings: Settings;
  model: Model;
  /** Puts the days right if they're out of date, and says whether they were. */
  movedOn?: () => boolean;
  /** What's typed that isn't saved. Whoever has the form keeps it. */
  typed: Typed;
  /** Whether it has boxes for everything, not only weight and calories. */
  more?: boolean;
  /** Once both are saved, it's one line with a button to change them. */
  shrinks?: boolean;
  /** Resolves once `days` has what was saved. */
  onsaved: () => Promise<void>;
  /** Goes to the next day, if there's one. It's told whether anything was saved. */
  onnext?: (isSaved: boolean) => Promise<void>;
  extra?: Snippet;
};
let {
  weightLabel,
  weightOn,
  kcalLabel,
  kcalOn,
  weighed,
  eaten,
  days,
  settings,
  model,
  movedOn,
  typed = $bindable(),
  more = $bindable(false),
  shrinks = false,
  onsaved,
  onnext,
  extra,
}: Props = $props();
const id = $props.id();

let problems = $state<Problems>({});
// These are about one day, so they go if another is chosen.
let said = $state<{ on: Day; asked: string[]; status: string }>();
let box: HTMLElement;
let form = $state<HTMLFormElement>();
let change = $state<HTMLButtonElement>();
let question = $state<HTMLElement>();

const weight_kg = $derived(days.get(weightOn)?.weight_kg ?? null);
const kcal = $derived(days.get(kcalOn)?.kcal ?? null);
const sheet = $derived<Sheet>({ weightOn, kcalOn, days, units: settings });
const text = (box: Box) => textIn(sheet, typed, box);
const hasChanged = $derived(boxesIn(typed).some((box) => isChanged(sheet, typed, box)));
// If something's typed in the rest, it still shows after they've been to another page.
// svelte-ignore state_referenced_locally
if (boxesIn(typed).some((box) => box !== "weight_kg" && box !== "kcal")) more = true;

/** The day they pressed Change on, so the next day starts afresh. */
let changing = $state<Day>();
const both = $derived(
  shrinks && weight_kg !== null && kcal !== null ? { weight_kg, kcal } : null,
);
const shrunk = $derived(changing === weightOn || hasChanged || more ? null : both);

// It can shrink or open by itself, such as when another tab saves something. If that
// takes away what they were on, focus moves to what's there instead. Safari doesn't
// focus a button that's clicked, so `acted` says when they pressed one.
let held = false;
let acted = false;
$effect.pre(() => {
  void shrunk;
  held = box?.contains(document.activeElement) ?? false;
});
$effect(() => {
  const next = shrunk ? change : form?.querySelector("input");
  if ((held || acted) && !box.contains(document.activeElement)) next?.focus();
  held = acted = false;
});

const asked = $derived(said?.on === weightOn ? said.asked : []);
const status = $derived(said?.on === weightOn ? said.status : "");
const say = (status: string, asked: string[] = []) => {
  said = { on: weightOn, asked, status };
};

/** Whether anything typed is different from what's saved. */
export function isTyping(): boolean {
  for (const box of boxesIn(typed))
    if (!isChanged(sheet, typed, box)) delete typed[box];
  return boxesIn(typed).length > 0;
}

function type(box: Box, text: string) {
  typed[box] = { text };
  isTyping();
  say("");
}

/** Whether to go to the next day after saving. */
let movingOn = false;

async function save(sure: boolean) {
  if (movedOn?.()) {
    say(
      "It's a new day, so the dates above have changed. Check them, then save again.",
    );
    await tick();
    form?.querySelector("input")?.focus();
    return;
  }
  const read = readBoxes(sheet, typed);
  const { changes } = read;
  problems = read.problems;
  if (Object.keys(problems).length) {
    await tick();
    form?.querySelector<HTMLElement>(".wrong input")?.focus();
    return;
  }
  if (!changes.size) {
    if (movingOn) {
      await moveOn(false);
      return;
    }
    say("There's nothing new to save.");
    await shrink();
    return;
  }
  const unlikely = sure ? [] : questions(model, settings, days, changes);
  if (unlikely.length) {
    say("", unlikely);
    await tick();
    question?.focus();
    return;
  }
  // They can carry on typing while it saves.
  const sent = { ...typed };
  try {
    await saveDays(changes);
  } catch {
    say("This couldn't be saved. What you typed is still here.");
    return;
  }
  if (movingOn) {
    await moveOn(true);
    return;
  }
  await onsaved();
  for (const box of boxesIn(sent)) if (typed[box] === sent[box]) delete typed[box];
  say("Saved.");
  await shrink();
}

async function moveOn(isSaved: boolean) {
  // Anything typed while it was saving was for the day before.
  for (const box of boxesIn(typed)) delete typed[box];
  await onnext?.(isSaved);
  await tick();
  form?.querySelector("input")?.focus();
}

async function shrink() {
  acted = both !== null;
  changing = undefined;
  more = false;
  await tick();
  // What they pressed, or were typing in, may have gone.
  if (document.activeElement === document.body) {
    form?.querySelector<HTMLElement>("[type=submit]")?.focus();
  }
}

async function showMore() {
  more = true;
  await tick();
  form?.querySelector<HTMLElement>("fieldset input")?.focus();
}

function open() {
  acted = true;
  changing = weightOn;
  say("");
}

function cancel() {
  for (const box of boxesIn(typed)) delete typed[box];
  problems = {};
  say("");
  shrink();
}

function submit(event: SubmitEvent) {
  event.preventDefault();
  movingOn = false;
  save(false);
}

function saveAndMoveOn() {
  movingOn = true;
  save(false);
}

async function goBack() {
  say("");
  await tick();
  form?.querySelector("input")?.focus();
}
</script>

<div bind:this={box}>
  {#if shrunk}
    <div class="brief">
      <p>
        <span
          >Today <strong>{showWeight(shrunk.weight_kg, settings.unit)}</strong></span
        >
        <span>Yesterday <strong>{showKcal(shrunk.kcal)}</strong></span>
      </p>
      <button
        type="button"
        class="quiet"
        aria-label="Change today's weight and yesterday's calories"
        bind:this={change}
        onclick={open}
      >
        Change
      </button>
    </div>
  {:else}
    <form bind:this={form} onsubmit={submit} novalidate>
      <Field
        label={weightLabel}
        suffix={settings.unit}
        bind:problem={problems.weight_kg}
        bind:value={() => text("weight_kg"), (value) => type("weight_kg", value)}
      />
      <Field
        label={kcalLabel}
        suffix="kcal"
        bind:problem={problems.kcal}
        bind:value={() => text("kcal"), (value) => type("kcal", value)}
      />
      {#if more}
        {#key weightOn}
          <MoreFields {sheet} {typed} bind:problems {weighed} {eaten} ontype={type} />
        {/key}
      {/if}
      {#if asked.length}
        <section
          class="question"
          aria-labelledby="{id}-question"
          tabindex="-1"
          bind:this={question}
        >
          <div id="{id}-question">
            {#each asked as text (text)}
              <p>{text}</p>
            {/each}
          </div>
          <div class="buttons">
            <button type="button" onclick={() => save(true)}>Save anyway</button>
            <button type="button" class="quiet" onclick={goBack}>Go back</button>
          </div>
        </section>
      {:else}
        <div class="buttons">
          <button type="submit">Save</button>
          {#if !more}
            <button type="button" class="quiet" onclick={showMore}>More</button>
          {:else if onnext}
            <button type="button" class="quiet" onclick={saveAndMoveOn}>
              Save and next day
            </button>
          {/if}
          {#if both || (shrinks && more)}
            <button type="button" class="quiet" onclick={cancel}>Cancel</button>
          {/if}
          {@render extra?.()}
        </div>
      {/if}
    </form>
  {/if}
  <!-- Outside the form, so "Saved." is still announced when that shrinks. -->
  <p class="status" role="status">{status}</p>
</div>
