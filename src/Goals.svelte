<script lang="ts">
import type { Basis } from "./basis";
import Figures from "./Figures.svelte";
import { showSpan, showWeights } from "./numbers";
import type { Settings } from "./records";

type Props = { settings: Settings; basis: Basis };
let { settings, basis }: Props = $props();
const id = $props.id();

const rows = $derived.by(() => {
  const { goals, macros, unit } = settings;
  const body_fat = macros.use_scale
    ? "Needs a DEXA, an estimate or a scale reading"
    : "Needs a DEXA or an estimate";
  const all = [
    { is: "weight_kg", name: "weight", needs: "" },
    { is: "bmi", name: `BMI of ${goals.bmi}`, needs: "Needs your height, in settings" },
    {
      is: "body_fat",
      name: `body fat of ${goals.body_fat && showSpan(goals.body_fat)}`,
      needs: basis.lean
        ? `Can't be worked out, as ${showSpan(macros.lean_loss)} of what you lose or gain isn't fat`
        : body_fat,
    },
  ] as const;
  return all
    .filter(({ is }) => goals[is] !== null)
    .map(({ is, name, needs }) => {
      const found = basis.goals.find((goal) => goal.is === is);
      const isMilestone = is !== "body_fat" && goals.body_fat !== null;
      return {
        name: `${isMilestone ? "Milestone" : "Goal"} ${name}`,
        value: found ? showWeights([found.low_kg, found.high_kg], unit) : needs,
      };
    });
});
</script>

{#if rows.length}
  <section class="card goals" aria-labelledby="{id}-goals">
    <h2 id="{id}-goals">Goals</h2>
    <Figures {rows} />
  </section>
{/if}
