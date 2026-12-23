<script lang="ts">
import { onMount, tick } from "svelte";
import { hold } from "./busy";
import Choices from "./Choices.svelte";
import { today } from "./days";
import Field from "./Field.svelte";
import {
  LOWEST_FLOOR,
  type Read,
  readDaily,
  readFloor,
  readRate,
  readWeight,
  showKcal,
  showWeight,
  typedNumber,
  USUAL_FLOOR,
} from "./numbers";
import type { Aim, Goal, Settings, Unit } from "./records";
import { saveSettings } from "./storage";

type Props = {
  /** null the first time, when it asks for today's weight too. */
  settings: Settings | null;
  /** Their latest weight, to show each rate in kg or lb. */
  latest_kg: number | null;
  onsaved: () => void;
};
let { settings, latest_kg, onsaved }: Props = $props();

const RATES = ["0.25", "0.5", "0.75"];

// It's only made once each time the page is opened, so it keeps what's typed.
// svelte-ignore state_referenced_locally
const old = settings;
const own = old?.plan.kind === "own" ? old.plan : null;
const oldRate = own && own.goal !== "stay" ? typedNumber(own.rate) : "";

let unit = $state<Unit>(old?.unit ?? "kg");
let weight = $state("");
let goal = $state<Goal | null>(own?.goal ?? null);
let rate = $state<string | null>(
  oldRate === "" || RATES.includes(oldRate) ? oldRate || null : "other",
);
let otherRate = $state(RATES.includes(oldRate) ? "" : oldRate);
let guess = $state(typedNumber(old?.guess_kcal ?? null));
let floor = $state(typedNumber(own?.floor_kcal ?? USUAL_FLOOR));
let supervised = $state(old?.plan.kind === "supervised");
let target = $state(old?.plan.kind === "supervised" ? typedNumber(old.plan.kcal) : "");

type Name = "weight" | "goal" | "rate" | "otherRate" | "guess" | "floor" | "target";
let problems = $state<Partial<Record<Name, string>>>({});
let failed = $state("");
let form: HTMLFormElement;
let release: (() => void) | undefined;
const typing = () => {
  release ??= hold();
};
onMount(() => () => release?.());

const kg = $derived.by(() => {
  if (old) return latest_kg;
  const read = readWeight(weight, unit);
  return "value" in read ? read.value : null;
});
const aWeek = (percent: number) =>
  kg === null ? "" : `about ${showWeight((kg * percent) / 100, unit)} a week`;
const other = $derived.by(() => {
  const read = readRate(otherRate);
  return "value" in read ? aWeek(read.value) : "";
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
    let aim: Aim = { goal: "stay" };
    if (!goal) problems.goal = "Choose one.";
    else if (goal !== "stay") {
      if (!rate) problems.rate = "Choose one.";
      const percent =
        rate === "other" ? value("otherRate", readRate(otherRate)) : Number(rate);
      aim = { goal, rate: percent };
    }
    plan = { kind: "own", ...aim, floor_kcal: value("floor", readFloor(floor)) };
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

<form bind:this={form} class="card" onsubmit={submit} oninput={typing} novalidate>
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
    <Choices
      label="Goal"
      options={[
        { value: "lose", label: "Lose weight" },
        { value: "stay", label: "Stay about the same" },
        { value: "gain", label: "Gain weight" },
      ]}
      problem={problems.goal}
      bind:value={goal}
    />
    {#if goal === "lose" || goal === "gain"}
      <Choices
        label="How fast"
        options={[
          ...RATES.map((value) => ({
            value,
            label: `${value}% a week`,
            note: aWeek(Number(value)),
          })),
          { value: "other", label: "Another number", note: "" },
        ]}
        problem={problems.rate}
        bind:value={rate}
      />
      {#if rate === "other"}
        <Field
          label="% of your weight a week"
          suffix="%"
          hint={other}
          problem={problems.otherRate}
          bind:value={otherRate}
        />
      {/if}
    {/if}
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
