<script module lang="ts">
/** What's typed in the form, for when they come back to it. */
export interface TypedSettings {
  unit: Unit;
  length_unit: LengthUnit;
  weight: string;
  typed: TypedPlan;
  guess: string;
  supervised: boolean;
  extras: TypedExtras;
  target: string;
}
</script>

<script lang="ts">
import { onDestroy, tick } from "svelte";
import AimFields from "./AimFields.svelte";
import BodyFields from "./BodyFields.svelte";
import { hold } from "./busy";
import Choices from "./Choices.svelte";
import { today } from "./days";
import ExtraFields from "./ExtraFields.svelte";
import {
  changeExtraUnits,
  type ExtraProblems,
  readAims,
  readBody,
  type TypedExtras,
  typedExtras,
} from "./extras";
import Field from "./Field.svelte";
import {
  LOWEST_FLOOR,
  type Read,
  readDaily,
  readWeight,
  showKcal,
  typedNumber,
} from "./numbers";
import { type PlanProblems, readPlan, type TypedPlan, typedPlan } from "./plan";
import { type LengthUnit, type Settings, UNTOUCHED, type Unit } from "./records";
import { saveSettings } from "./storage";

type Props = {
  /** null the first time, when it asks for today's weight too. */
  settings: Settings | null;
  /** Their latest weight, to show each rate in kg or lb. */
  latest_kg: number | null;
  /** They've logged enough food that a first guess isn't used. */
  guess_over: boolean;
  /** What was typed and not saved, if they've left this page and come back. */
  kept?: TypedSettings;
  onsaved: () => void;
};
let { settings, latest_kg, guess_over, kept = $bindable(), onsaved }: Props = $props();

// It's only made once each time the page is opened, so it keeps what's typed.
// svelte-ignore state_referenced_locally
const old = settings;
const own = old?.plan.kind === "own" ? old.plan : null;

// svelte-ignore state_referenced_locally
const back = kept;

let unit = $state<Unit>(back?.unit ?? old?.unit ?? "kg");
let length_unit = $state<LengthUnit>(back?.length_unit ?? old?.length_unit ?? "cm");
let weight = $state(back?.weight ?? "");
let typed = $state(back?.typed ?? typedPlan(own));
let guess = $state(back?.guess ?? typedNumber(old?.guess_kcal ?? null));
let supervised = $state(back?.supervised ?? old?.plan.kind === "supervised");
// svelte-ignore state_referenced_locally
let extras = $state(
  back?.extras ?? typedExtras(old ?? UNTOUCHED, { unit, length_unit }),
);
let extraProblems = $state<ExtraProblems>({});
let target = $state(
  back?.target ?? (old?.plan.kind === "supervised" ? typedNumber(old.plan.kcal) : ""),
);

type Name = "weight" | "guess" | "target";
let problems = $state<PlanProblems & Partial<Record<Name, string>>>({});
let failed = $state("");
let form: HTMLFormElement;
let isTyping = $state(back !== undefined);
$effect(() => (isTyping ? hold() : undefined));
onDestroy(() => {
  const now = { unit, length_unit, weight, typed, guess, supervised, extras, target };
  kept = isTyping ? $state.snapshot(now) : undefined;
});

const kg = $derived.by(() => {
  if (old) return latest_kg;
  const read = readWeight(weight, unit);
  return "value" in read ? read.value : null;
});

const guessHint = $derived.by(() => {
  const [all, own] = guess_over
    ? [
        "This isn't used now, as you've logged eight weeks of food. Your TDEE and targets will be the same whatever's here, or if it's blank.",
        "It only matters if you change a weigh-in or work out a past week from before then.",
      ]
    : [
        "Only a first guess, for when you start logging. It matters less each week, and isn't used once you've logged eight weeks of food.",
        "If you leave it blank, targets start after three weeks of logging weight and food.",
      ];
  return supervised ? all : `${all} ${own}`;
});

function changeUnits(to: { unit?: Unit; length_unit?: LengthUnit }) {
  const from = { unit, length_unit };
  const next = { ...from, ...to };
  changeExtraUnits(extras, from, next);
  ({ unit, length_unit } = next);
}

function read(): { found: Settings | null; weight_kg: number | null } {
  problems = {};
  const value = (name: Name, result: Read) => {
    if ("value" in result) return result.value;
    problems[name] = result.problem;
    return 0;
  };
  const weight_kg = old ? null : value("weight", readWeight(weight, unit));
  const guess_kcal = guess.trim() ? value("guess", readDaily(guess)) : null;
  let plan: Settings["plan"] | null = null;
  if (supervised) {
    plan = { kind: "supervised", kcal: value("target", readDaily(target)) };
  } else {
    const chosen = readPlan(typed);
    if ("plan" in chosen) plan = chosen.plan;
    else Object.assign(problems, chosen.problems);
  }
  // A care team's diet has no boxes for goals and macros, so they stay as they were.
  const { goals, macros } = old ?? UNTOUCHED;
  const more = supervised
    ? { aims: { goals, macros } }
    : readAims(extras, { unit, length_unit });
  const body = readBody(extras, { unit, length_unit });
  extraProblems = {
    ...("problems" in more && more.problems),
    ...("problems" in body && body.problems),
  };
  const right = Object.keys(problems).length === 0;
  if (!right || !plan || "problems" in more || "problems" in body) {
    return { found: null, weight_kg };
  }
  // Setup doesn't ask, so it goes by the unit for weight.
  const lengths = old ? length_unit : unit === "lb" ? "in" : "cm";
  return {
    found: { unit, length_unit: lengths, guess_kcal, plan, ...body.body, ...more.aims },
    weight_kg,
  };
}

async function submit(event: SubmitEvent) {
  event.preventDefault();
  const { found, weight_kg } = read();
  if (!found) {
    await tick();
    // Otherwise what's wrong could be out of sight.
    for (const part of form.querySelectorAll("details:has(.wrong)")) {
      part.setAttribute("open", "");
    }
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
  isTyping = false;
  onsaved();
}
</script>

<form
  bind:this={form}
  class="card"
  onsubmit={submit}
  oninput={() => {
    isTyping = true;
  }}
  novalidate
>
  <div class="part">
    <Choices
      label="Unit for weight"
      inline
      options={[
        { value: "kg", label: "kg" },
        { value: "lb", label: "lb" },
      ]}
      bind:value={() => unit, (unit) => changeUnits({ unit })}
    />
    {#if old}
      <Choices
        label="Unit for measurements"
        inline
        options={[
          { value: "cm", label: "cm" },
          { value: "in", label: "in" },
        ]}
        bind:value={() => length_unit, (length_unit) => changeUnits({ length_unit })}
      />
    {:else}
      <Field
        label="Weight today"
        suffix={unit}
        bind:problem={problems.weight}
        bind:value={weight}
      />
    {/if}

    {#if !supervised}
      <AimFields bind:typed bind:problems {kg} {unit} />
    {/if}
  </div>

  <div class="part">
    <Field
      label="Roughly what you burn a day (optional)"
      suffix="kcal"
      whole
      hint={guessHint}
      bind:problem={problems.guess}
      bind:value={guess}
    />

    {#if supervised}
      <Field
        label="Daily target from your care team"
        suffix="kcal"
        whole
        hint="The app won't set any targets of its own."
        bind:problem={problems.target}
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
        bind:problem={problems.floor}
        bind:value={typed.floor}
      />
    {/if}
    <label class="tick">
      <input type="checkbox" bind:checked={supervised}>
      <span>I'm on a diet this low with medical supervision.</span>
    </label>
  </div>

  {#if old}
    <div class="parts">
      {#if !supervised}
        <ExtraFields
          bind:typed={extras}
          bind:problems={extraProblems}
          units={{ unit, length_unit }}
        />
      {/if}
      <BodyFields
        bind:typed={extras}
        bind:problems={extraProblems}
        units={{ unit, length_unit }}
      />
    </div>
  {/if}

  <div class="buttons finish">
    <button type="submit">{old ? "Save" : "Start"}</button>
    {#if old}
      <a
        class="button quiet"
        href="#home"
        onclick={() => {
          isTyping = false;
        }}
      >
        Cancel
      </a>
    {/if}
  </div>
  <p class="status" role="status">{failed}</p>
</form>
