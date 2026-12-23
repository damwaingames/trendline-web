<script lang="ts">
import { type Snippet, tick } from "svelte";
import { questions } from "./checks";
import type { Day } from "./days";
import Field from "./Field.svelte";
import type { Model } from "./model";
import { type Read, readFood, readWeight, typedNumber, typedWeight } from "./numbers";
import type { Days, Logged, Settings } from "./records";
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
  onsaved: () => void;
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
  onsaved,
  extra,
}: Props = $props();
const id = $props.id();

type Name = keyof Logged;
let typed = $state<Partial<Record<Name, string>>>({});
let problems = $state<Partial<Record<Name, string>>>({});
// These are about one day, so they go if another is chosen.
let said = $state<{ on: Day; asked: string[]; status: string }>();
let form: HTMLFormElement;
let question = $state<HTMLElement>();

const saved = $derived({
  weight_kg: typedWeight(days.get(weightOn)?.weight_kg ?? null, settings.unit),
  kcal: typedNumber(days.get(kcalOn)?.kcal ?? null),
});

const asked = $derived(said?.on === weightOn ? said.asked : []);
const status = $derived(said?.on === weightOn ? said.status : "");
const say = (status: string, asked: string[] = []) => {
  said = { on: weightOn, asked, status };
};

/** Whether anything typed is different from what's saved. */
export function isTyping(): boolean {
  for (const name of ["weight_kg", "kcal"] as const) {
    if (typed[name]?.trim() === saved[name]) delete typed[name];
  }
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
    form.querySelector("input")?.focus();
    return;
  }
  const { changes, found } = read();
  problems = found;
  if (Object.keys(found).length) {
    await tick();
    form.querySelector<HTMLElement>(".wrong input")?.focus();
    return;
  }
  if (!changes.size) {
    say("There's nothing new to save.");
    return;
  }
  const unlikely = sure ? [] : questions(model, settings, days, changes);
  if (unlikely.length) {
    say("", unlikely);
    await tick();
    question?.focus();
    return;
  }
  try {
    await saveDays(changes);
  } catch {
    say("This couldn't be saved. What you typed is still here.");
    return;
  }
  typed = {};
  say("Saved.");
  onsaved();
}

function submit(event: SubmitEvent) {
  event.preventDefault();
  save(false);
}

async function goBack() {
  say("");
  await tick();
  form.querySelector("input")?.focus();
}
</script>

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
      {@render extra?.()}
    </div>
  {/if}
  <p class="status" role="status">{status}</p>
</form>
