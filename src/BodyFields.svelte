<script lang="ts">
import { inTitle } from "./describe";
import type { ExtraProblems, TypedExtras } from "./extras";
import Field from "./Field.svelte";
import { GARMENT_NAMES, lengthsFor, systemName } from "./measured";
import { GARMENTS, type Garment, SYSTEMS, type Units } from "./records";
import Select from "./Select.svelte";
import { wide } from "./wide";

type Props = { typed: TypedExtras; problems: ExtraProblems; units: Units };
let { typed = $bindable(), problems = $bindable(), units }: Props = $props();

const COLLARS = { in: "Collar in inches", cm: "Collar in cm" };
const label = (garment: Garment, system: string) =>
  garment === "shirt" ? COLLARS[system as "in" | "cm"] : inTitle(systemName(system));
/** With room for it, there's no need to open it first. */
const isOpen = wide.current;
</script>

<details class="groups" open={isOpen}>
  <summary>Height and clothing sizes</summary>
  <p>These are for the Body page, next to your measurements.</p>
  <Field
    label="Height"
    suffix={units.length_unit}
    hint="For BMI and waist to height.{units.length_unit === "in"
      ? " 5 feet is 60 inches."
      : ""}"
    bind:problem={problems.height}
    bind:value={typed.height}
  />
  {#each GARMENTS as garment (garment)}
    <Select
      label="{GARMENT_NAMES[garment]} size"
      hint="From your {lengthsFor(garment)}."
      options={[
        { value: null, label: "Off" },
        ...SYSTEMS[garment].map((system) => ({
          value: system,
          label: label(garment, system),
        })),
      ]}
      bind:value={typed.sizes[garment]}
    />
  {/each}
</details>
