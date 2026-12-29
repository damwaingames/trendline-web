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
import type { Days, Rename, Settings, Source } from "./records";
import { whyNotSaved } from "./saving";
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
  renamed_scales: readonly Rename[];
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
  /** Reads everything again, in case another tab has changed it. */
  refresh: () => Promise<void>;
  /** Resolves once `days` has what was saved. */
  onsaved: () => Promise<void>;
  /** Called after that, unless they've typed something else since. */
  ondone?: () => void;
  /** Goes to the next day, if there's one. It's told whether anything was saved. */
  onnext?: (isSaved: boolean) => void;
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
  renamed_scales,
  settings,
  model,
  movedOn,
  typed = $bindable(),
  more = $bindable(false),
  shrinks = false,
  refresh,
  onsaved,
  ondone,
  onnext,
  extra,
}: Props = $props();
const id = $props.id();

let problems = $state<Problems>({});
// These are about one day, so they go if another is chosen.
let said = $state<{
  on: Day;
  status: string;
  asked: string[];
  /** Whether they were going to the next day when it asked. */
  next: boolean;
}>();
let box: HTMLElement;
let form = $state<HTMLFormElement>();
let change = $state<HTMLButtonElement>();
let question = $state<HTMLElement>();

const weight_kg = $derived(days.get(weightOn)?.weight_kg ?? null);
const kcal = $derived(days.get(kcalOn)?.kcal ?? null);
const sheet = $derived<Sheet>({
  weightOn,
  kcalOn,
  days,
  renamed_scales,
  units: settings,
});
const text = (box: Box) => textIn(sheet, typed, box);
const hasChanged = $derived(boxesIn(typed).some((box) => isChanged(sheet, typed, box)));
const needsMore = () =>
  boxesIn(typed).some((box) => box !== "weight_kg" && box !== "kcal");
let measuring = $state(false);
// If something's typed in the rest, it still shows after they've been to another page.
if (needsMore()) more = true;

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
const say = (status: string, asked: string[] = [], next = false) => {
  said = { on: weightOn, status, asked, next };
};

/** Whether anything typed is different from what's saved. */
export function isTyping(): boolean {
  for (const box of boxesIn(typed))
    if (!isChanged(sheet, typed, box)) delete typed[box];
  return boxesIn(typed).length > 0;
}

function type(box: Box, text: string, source?: Source) {
  typed[box] = { text, source };
  isTyping();
  say("");
}

async function save({ sure = false, next = false } = {}) {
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
    if (next) {
      await moveOn(false);
      return;
    }
    say("There's nothing new to save.");
    await shrink();
    return;
  }
  const unlikely = sure ? [] : questions(model, settings, days, changes);
  if (unlikely.length) {
    say("", unlikely, next);
    await tick();
    question?.focus();
    return;
  }
  // They can carry on typing while it saves.
  const sent = { ...typed };
  try {
    await saveDays(changes, renamed_scales);
  } catch (error) {
    say(await whyNotSaved(error, "What you typed is still here.", refresh));
    return;
  }
  await onsaved();
  for (const box of boxesIn(sent)) if (typed[box] === sent[box]) delete typed[box];
  if (!isTyping()) {
    if (next) {
      await moveOn(true);
      return;
    }
    if (ondone) {
      // It can still be there, and what it said was about what's now saved.
      say("");
      ondone();
      return;
    }
  }
  say("Saved.");
  await shrink();
}

async function moveOn(isSaved: boolean) {
  clear();
  onnext?.(isSaved);
  await tick();
  form?.querySelector("input")?.focus();
}

async function shrink() {
  acted = both !== null;
  changing = undefined;
  more = needsMore();
  if (!more) measuring = false;
  await tick();
  // What they pressed, or were typing in, may have gone.
  if (document.activeElement === document.body) {
    form?.querySelector<HTMLElement>("[type=submit]")?.focus();
  }
}

async function showMore() {
  more = true;
  say("");
  await tick();
  form?.querySelector<HTMLElement>("fieldset input")?.focus();
}

function open() {
  acted = true;
  changing = weightOn;
  say("");
}

/** Goes to the first box, which can be behind the one line. */
export function start() {
  if (shrunk) open();
  else form?.querySelector("input")?.focus();
}

/** Forgets what's typed, or only some of it, and what it said about that. */
export function clear(boxes: readonly Box[] = boxesIn(typed)) {
  for (const box of boxes) delete typed[box];
  problems = {};
  said = undefined;
}

function cancel() {
  clear();
  shrink();
}

function submit(event: SubmitEvent) {
  event.preventDefault();
  save();
}

async function goBack() {
  say("");
  await tick();
  form?.querySelector("input")?.focus();
}
</script>

{#snippet moreLabel()}
  <span class="narrow">More</span>
  <span class="only-wide">Macros, body fat and measurements</span>
{/snippet}

<div class="entry" bind:this={box}>
  {#if shrunk}
    <div class="brief">
      <p>
        <span
          >Today <strong>{showWeight(shrunk.weight_kg, settings.unit)}</strong></span
        >
        <span>Yesterday <strong>{showKcal(shrunk.kcal)}</strong></span>
      </p>
      <div class="buttons">
        <button
          type="button"
          class="quiet"
          aria-label="Change today's weight and yesterday's calories"
          bind:this={change}
          onclick={open}
        >
          Change
        </button>
        <button type="button" class="quiet" onclick={showMore}>
          {@render moreLabel()}
        </button>
      </div>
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
        <!-- So that naming a new scale doesn't carry on to another day. -->
        {#key weightOn}
          <MoreFields
            {sheet}
            {typed}
            bind:problems
            bind:measuring
            {weighed}
            {eaten}
            ontype={type}
          />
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
            <button
              type="button"
              onclick={() => save({ sure: true, next: said?.next })}
            >
              Save anyway
            </button>
            <button type="button" class="quiet" onclick={goBack}>Go back</button>
          </div>
        </section>
      {:else}
        <div class="buttons">
          <button type="submit">Save</button>
          {#if !more}
            <button type="button" class="quiet" onclick={showMore}>
              {@render moreLabel()}
            </button>
          {:else if onnext}
            <button type="button" class="quiet" onclick={() => save({ next: true })}>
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
