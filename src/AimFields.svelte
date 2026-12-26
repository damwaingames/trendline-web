<script lang="ts">
import Choices from "./Choices.svelte";
import Field from "./Field.svelte";
import { readRate, showWeight } from "./numbers";
import { type PlanProblems, RATES, type TypedPlan } from "./plan";
import type { Unit } from "./records";

type Props = {
  typed: TypedPlan;
  problems: PlanProblems;
  /** What they weigh, to show each rate in kg or lb. */
  kg: number | null;
  unit: Unit;
};
let { typed = $bindable(), problems = $bindable(), kg, unit }: Props = $props();

const aWeek = (percent: number) =>
  kg === null ? "" : `about ${showWeight((kg * percent) / 100, unit)} a week`;
const other = $derived.by(() => {
  const read = readRate(typed.otherRate);
  return "value" in read ? aWeek(read.value) : "";
});
</script>

<Choices
  label="Goal"
  options={[
    { value: "lose", label: "Lose weight" },
    { value: "stay", label: "Stay about the same" },
    { value: "gain", label: "Gain weight" },
  ]}
  bind:problem={problems.goal}
  bind:value={typed.goal}
/>
{#if typed.goal === "lose" || typed.goal === "gain"}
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
    bind:problem={problems.rate}
    bind:value={typed.rate}
  />
  {#if typed.rate === "other"}
    <Field
      label="% of your weight a week"
      suffix="%"
      hint={other}
      bind:problem={problems.otherRate}
      bind:value={typed.otherRate}
    />
  {/if}
{/if}
