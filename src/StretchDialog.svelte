<script lang="ts">
import { onMount, tick } from "svelte";
import AimFields from "./AimFields.svelte";
import { type AimProblems, readAim, typedAim } from "./aim";
import { hold } from "./busy";
import { type Day, isDay, showDay, today } from "./days";
import Field from "./Field.svelte";
import { LOWEST_FLOOR, readFloor, showKcal, typedNumber } from "./numbers";
import type { Stretch } from "./past";
import type { Unit } from "./records";

type Props = {
  /** The one to change, or null to add one. */
  stretch: Stretch | null;
  /** What to start the floor at, if this doesn't have one. */
  floor_kcal: number;
  /** The first and last days it can start on. */
  first: Day;
  last: Day;
  /** Days that others start on. */
  taken: readonly Day[];
  unit: Unit;
  weightOn: (day: Day | null) => number | null;
  ondone: (stretch: Stretch) => void;
  onclose: () => void;
};
let {
  stretch,
  floor_kcal,
  first,
  last,
  taken,
  unit,
  weightOn,
  ondone,
  onclose,
}: Props = $props();
const id = $props.id();
const now = today();

// It's made again each time it's opened, so it keeps what's typed.
// svelte-ignore state_referenced_locally
const [old, usual] = [stretch, floor_kcal];
const own = old?.plan.kind === "own" ? old.plan : null;
const isFirst = old?.from === null;

let from = $state(old?.from ?? "");
let aim = $state(typedAim(own));
let floor = $state(typedNumber(own?.floor_kcal ?? usual));
let supervised = $state(old?.plan.kind === "supervised");
let problems = $state<AimProblems & { from?: string; floor?: string }>({});
let dialog: HTMLDialogElement;
let form: HTMLFormElement;

onMount(() => {
  dialog.showModal();
  return hold();
});

function read(): Stretch | null {
  problems = {};
  if (!isFirst) {
    if (!isDay(from) || from < first || from > last) {
      problems.from = `Choose a day from ${showDay(first, now)} to ${showDay(last, now)}.`;
    } else if (taken.includes(from)) {
      problems.from = "There's already a change on this day.";
    }
  }
  let plan: Stretch["plan"] = { kind: "supervised" };
  if (!supervised) {
    const chosen = readAim(aim);
    if ("problems" in chosen) Object.assign(problems, chosen.problems);
    const least = readFloor(floor);
    if ("problem" in least) problems.floor = least.problem;
    if ("aim" in chosen && "value" in least) {
      plan = { kind: "own", ...chosen.aim, floor_kcal: least.value };
    }
  }
  if (Object.keys(problems).length) return null;
  return { from: isFirst ? null : from, plan };
}

async function submit(event: SubmitEvent) {
  event.preventDefault();
  const found = read();
  if (!found) {
    await tick();
    form.querySelector<HTMLElement>(".wrong input")?.focus();
    return;
  }
  ondone(found);
  dialog.close();
}
</script>

<dialog bind:this={dialog} aria-labelledby="{id}-title" {onclose}>
  <h2 id="{id}-title">{old ? "Change this" : "Add a change"}</h2>
  <form bind:this={form} onsubmit={submit} novalidate>
    {#if !isFirst}
      <div class={["field", { wrong: problems.from }]}>
        <label for="{id}-from">From</label>
        <div class="box">
          <input
            id="{id}-from"
            type="date"
            min={first}
            max={last}
            bind:value={from}
            aria-invalid={problems.from ? "true" : undefined}
            aria-describedby={problems.from ? `${id}-problem` : undefined}
          >
        </div>
        {#if problems.from}
          <p class="problem" id="{id}-problem">{problems.from}</p>
        {/if}
      </div>
    {/if}
    {#if !supervised}
      <AimFields
        bind:typed={aim}
        {problems}
        kg={weightOn(isFirst ? null : from)}
        {unit}
      />
      <Field
        label="Calorie floor"
        suffix="kcal"
        whole
        hint="Targets never go below this. It can't be under {showKcal(LOWEST_FLOOR)}."
        problem={problems.floor}
        bind:value={floor}
      />
    {/if}
    <label class="tick">
      <input type="checkbox" bind:checked={supervised}>
      <span>I was on a diet this low with medical supervision.</span>
    </label>
    <div class="buttons">
      <button type="submit">Done</button>
      <button type="button" class="quiet" onclick={() => dialog.close()}>Cancel</button>
    </div>
  </form>
</dialog>
