<script lang="ts">
import { tick } from "svelte";
import AimFields from "./AimFields.svelte";
import { type AimProblems, readAim, typedAim } from "./aim";
import { hold } from "./busy";
import Choices from "./Choices.svelte";
import { today } from "./days";
import Field from "./Field.svelte";
import {
  LOWEST_FLOOR,
  type Read,
  readDaily,
  readFloor,
  readWeight,
  showKcal,
  typedNumber,
  USUAL_FLOOR,
} from "./numbers";
import type { Settings, Unit } from "./records";
import { saveSettings } from "./storage";

type Props = {
  /** null the first time, when it asks for today's weight too. */
  settings: Settings | null;
  /** Their latest weight, to show each rate in kg or lb. */
  latest_kg: number | null;
  onsaved: () => void;
};
let { settings, latest_kg, onsaved }: Props = $props();

// It's only made once each time the page is opened, so it keeps what's typed.
// svelte-ignore state_referenced_locally
const old = settings;
const own = old?.plan.kind === "own" ? old.plan : null;

let unit = $state<Unit>(old?.unit ?? "kg");
let weight = $state("");
let aim = $state(typedAim(own));
let guess = $state(typedNumber(old?.guess_kcal ?? null));
let floor = $state(typedNumber(own?.floor_kcal ?? USUAL_FLOOR));
let supervised = $state(old?.plan.kind === "supervised");
let target = $state(old?.plan.kind === "supervised" ? typedNumber(old.plan.kcal) : "");

type Name = "weight" | "guess" | "floor" | "target";
let problems = $state<AimProblems & Partial<Record<Name, string>>>({});
let failed = $state("");
let form: HTMLFormElement;
let typing = $state(false);
$effect(() => (typing ? hold() : undefined));

const kg = $derived.by(() => {
  if (old) return latest_kg;
  const read = readWeight(weight, unit);
  return "value" in read ? read.value : null;
});

function read(): { found: Settings | null; weight_kg: number | null } {
  problems = {};
  const value = (name: Name, result: Read) => {
    if ("value" in result) return result.value;
    problems[name] = result.problem;
    return 0;
  };
  const weight_kg = old ? null : value("weight", readWeight(weight, unit));
  const guess_kcal = guess.trim() ? value("guess", readDaily(guess)) : null;
  let plan: Settings["plan"];
  if (supervised) {
    plan = { kind: "supervised", kcal: value("target", readDaily(target)) };
  } else {
    const chosen = readAim(aim);
    if ("problems" in chosen) Object.assign(problems, chosen.problems);
    plan = {
      kind: "own",
      ...("aim" in chosen ? chosen.aim : { goal: "stay" }),
      floor_kcal: value("floor", readFloor(floor)),
    };
  }
  const right = Object.keys(problems).length === 0;
  return { found: right ? { unit, guess_kcal, plan } : null, weight_kg };
}

async function submit(event: SubmitEvent) {
  event.preventDefault();
  const { found, weight_kg } = read();
  if (!found) {
    await tick();
    form.querySelector<HTMLElement>(".wrong input")?.focus();
    return;
  }
  try {
    const first = weight_kg === null ? undefined : new Map([[today(), { weight_kg }]]);
    await saveSettings(found, first);
  } catch {
    failed = "This couldn't be saved. What you typed is still here.";
    return;
  }
  onsaved();
}
</script>

<form
  bind:this={form}
  class="card"
  onsubmit={submit}
  oninput={() => {
    typing = true;
  }}
  novalidate
>
  <Choices
    label="Unit for weight"
    inline
    options={[
      { value: "kg", label: "kg" },
      { value: "lb", label: "lb" },
    ]}
    bind:value={unit}
  />
  {#if !old}
    <Field
      label="Weight today"
      suffix={unit}
      problem={problems.weight}
      bind:value={weight}
    />
  {/if}

  {#if !supervised}
    <AimFields bind:typed={aim} {problems} {kg} {unit} />
  {/if}

  <Field
    label="Roughly what you burn a day (optional)"
    suffix="kcal"
    whole
    hint={supervised
      ? "Only a first guess, which what you log replaces."
      : "Only a first guess, which what you log replaces. If you leave it blank, targets start after three weeks of logging weight and food."}
    problem={problems.guess}
    bind:value={guess}
  />

  {#if supervised}
    <Field
      label="Daily target from your care team"
      suffix="kcal"
      whole
      hint="The app won't set any targets of its own."
      problem={problems.target}
      bind:value={target}
    />
  {:else}
    <Field
      label="Calorie floor"
      suffix="kcal"
      whole
      hint="Targets never go below this. It can't be under {showKcal(
        LOWEST_FLOOR,
      )}, because diets lower than that need specialist support."
      problem={problems.floor}
      bind:value={floor}
    />
  {/if}
  <label class="tick">
    <input type="checkbox" bind:checked={supervised}>
    <span>I'm on a diet this low with medical supervision.</span>
  </label>

  <div class="buttons">
    <button type="submit">{old ? "Save" : "Start"}</button>
    {#if old}
      <a class="button quiet" href="#home">Cancel</a>
    {/if}
  </div>
  <p class="status" role="status">{failed}</p>
</form>
