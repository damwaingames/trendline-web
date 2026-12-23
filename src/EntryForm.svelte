<script lang="ts">
import { type Snippet, tick } from "svelte";
import { questions } from "./checks";
import type { Day } from "./days";
import Field from "./Field.svelte";
import type { Model } from "./model";
import {
  type Read,
  readFood,
  readWeight,
  showKcal,
  showWeight,
  typedNumber,
  typedWeight,
} from "./numbers";
import type { Days, Logged, Settings, Typed } from "./records";
import { saveDays } from "./storage";

type Props = {
  weightLabel: string;
  weightOn: Day;
  kcalLabel: string;
  kcalOn: Day;
  days: Days;
  settings: Settings;
  model: Model;
  /** Puts the days right if they're out of date, and says whether they were. */
  movedOn?: () => boolean;
  /** What's typed that isn't saved. Whoever has the form keeps it. */
  typed: Typed;
  /** Once both are saved, it's one line with a button to change them. */
  shrinks?: boolean;
  /** Resolves once `days` has what was saved. */
  onsaved: () => Promise<void>;
  extra?: Snippet;
};
let {
  weightLabel,
  weightOn,
  kcalLabel,
  kcalOn,
  days,
  settings,
  model,
  movedOn,
  typed = $bindable(),
  shrinks = false,
  onsaved,
  extra,
}: Props = $props();
const id = $props.id();

type Name = keyof Logged;
const NAMES = ["weight_kg", "kcal"] as const;
let problems = $state<Partial<Record<Name, string>>>({});
// These are about one day, so they go if another is chosen.
let said = $state<{ on: Day; asked: string[]; status: string }>();
let box: HTMLElement;
let form = $state<HTMLFormElement>();
let change = $state<HTMLButtonElement>();
let question = $state<HTMLElement>();

const weight_kg = $derived(days.get(weightOn)?.weight_kg ?? null);
const kcal = $derived(days.get(kcalOn)?.kcal ?? null);
const saved = $derived({
  weight_kg: typedWeight(weight_kg, settings.unit),
  kcal: typedNumber(kcal),
});

/** The day they pressed Change on, so the next day starts afresh. */
let changing = $state<Day>();
const differs = (name: Name) =>
  typed[name] !== undefined && typed[name].trim() !== saved[name];
const both = $derived(
  shrinks && weight_kg !== null && kcal !== null ? { weight_kg, kcal } : null,
);
const shrunk = $derived(changing === weightOn || NAMES.some(differs) ? null : both);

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
  for (const name of NAMES) if (!differs(name)) delete typed[name];
  return Object.keys(typed).length > 0;
}

function type(name: Name, text: string) {
  typed[name] = text;
  isTyping();
  say("");
}

/** Only what's different, so a weight typed in lb isn't rounded by saving it again. */
function read() {
  const changes = new Map<Day, Partial<Logged>>();
  const found: typeof problems = {};
  const add = (name: Name, day: Day, reader: (text: string) => Read) => {
    const text = typed[name]?.trim();
    if (text === undefined || text === saved[name]) return;
    const result = text === "" ? { value: null } : reader(text);
    if ("problem" in result) found[name] = result.problem;
    else changes.set(day, { ...changes.get(day), [name]: result.value });
  };
  add("weight_kg", weightOn, (text) => readWeight(text, settings.unit));
  add("kcal", kcalOn, readFood);
  return { changes, found };
}

async function save(sure: boolean) {
  if (movedOn?.()) {
    say(
      "It's a new day, so the dates above have changed. Check them, then save again.",
    );
    await tick();
    form?.querySelector("input")?.focus();
    return;
  }
  const { changes, found } = read();
  problems = found;
  if (Object.keys(found).length) {
    await tick();
    form?.querySelector<HTMLElement>(".wrong input")?.focus();
    return;
  }
  if (!changes.size) {
    say("There's nothing new to save.");
    shrink();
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
  await onsaved();
  for (const name of NAMES) if (typed[name] === sent[name]) delete typed[name];
  say("Saved.");
  shrink();
  await tick();
  // "Save anyway" goes once it's pressed.
  if (document.activeElement === document.body) {
    form?.querySelector<HTMLElement>("[type=submit]")?.focus();
  }
}

function shrink() {
  acted = both !== null;
  changing = undefined;
}

function open() {
  acted = true;
  changing = weightOn;
  say("");
}

function cancel() {
  for (const name of NAMES) delete typed[name];
  problems = {};
  say("");
  shrink();
}

function submit(event: SubmitEvent) {
  event.preventDefault();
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
        problem={problems.weight_kg}
        bind:value={
          () => typed.weight_kg ?? saved.weight_kg,
          (text) => type("weight_kg", text)
        }
      />
      <Field
        label={kcalLabel}
        suffix="kcal"
        whole
        problem={problems.kcal}
        bind:value={() => typed.kcal ?? saved.kcal, (text) => type("kcal", text)}
      />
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
          {#if both}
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
