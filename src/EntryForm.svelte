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
  /** Whether there's anything typed that isn't saved. */
  typing?: boolean;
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
  typing = $bindable(false),
  onsaved,
  extra,
}: Props = $props();
const id = $props.id();

type Name = keyof Logged;
let typed = $state<Partial<Record<Name, string>>>({});
let problems = $state<Partial<Record<Name, string>>>({});
let asked = $state<string[]>([]);
let status = $state("");
let form: HTMLFormElement;
let question = $state<HTMLElement>();

const saved = $derived({
  weight_kg: typedWeight(days.get(weightOn)?.weight_kg ?? null, settings.unit),
  kcal: typedNumber(days.get(kcalOn)?.kcal ?? null),
});

function type(name: Name, text: string) {
  typed[name] = text;
  typing = true;
  asked = [];
  status = "";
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
  const { changes, found } = read();
  problems = found;
  if (Object.keys(found).length) {
    await tick();
    form.querySelector<HTMLElement>(".wrong input")?.focus();
    return;
  }
  if (!changes.size) {
    status = "There's nothing new to save.";
    return;
  }
  asked = sure ? [] : questions(model, settings, days, changes);
  if (asked.length) {
    await tick();
    question?.focus();
    return;
  }
  try {
    await saveDays(changes);
  } catch {
    status = "This couldn't be saved. What you typed is still here.";
    return;
  }
  typed = {};
  typing = false;
  status = "Saved.";
  onsaved();
}

function submit(event: SubmitEvent) {
  event.preventDefault();
  save(false);
}

async function goBack() {
  asked = [];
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
