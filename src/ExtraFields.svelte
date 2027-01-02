<script lang="ts">
import Choices from "./Choices.svelte";
import type { ExtraBox, ExtraProblems, TypedExtras } from "./extras";
import Field from "./Field.svelte";
import type { Units } from "./records";
import { wide } from "./wide";

type Props = { typed: TypedExtras; problems: ExtraProblems; units: Units };
let { typed = $bindable(), problems = $bindable(), units }: Props = $props();
const id = $props.id();
/** With room for it, there's no need to open it first. */
const isOpen = wide.current;
</script>

{#snippet field(box: ExtraBox, label: string, suffix?: string, hint?: string)}
  <Field {label} {suffix} {hint} bind:problem={problems[box]} bind:value={typed[box]} />
{/snippet}

<details class="groups" open={isOpen}>
  <summary>Goal weight, BMI or body fat</summary>
  <p>
    Any of these shows on the main screen as a weight. They don't change your calories.
  </p>
  {@render field("goal_weight", "Goal weight", units.unit)}
  {@render field(
    "bmi",
    "Goal BMI",
    undefined,
    "This needs your height, from Height and clothing sizes below.",
  )}
  <fieldset class="group" aria-describedby="{id}-fat">
    <legend>Goal body fat</legend>
    <p class="hint whole" id="{id}-fat">
      This needs some body fat logged. With this set, a goal weight or BMI is a
      milestone on the way to it.
    </p>
    <div class="pair">
      {@render field("body_fat_low", "Goal body fat", "%")}
      {@render field("body_fat_high", "Goal body fat, up to", "%")}
    </div>
  </fieldset>
</details>

<details class="groups" open={isOpen}>
  <summary>Protein, fat, carbs and fibre</summary>
  <p>
    Protein, fat and carbs show with your weekly target once there's body fat or a goal
    weight or BMI to work them out from. The app uses the first of these it finds: your
    latest DEXA, your scale's last 7 days, your latest estimate, then your goal weight
    or BMI. Carbs are the calories left, after allowing for fibre. A week you've
    accepted keeps the ones it has.
  </p>
  <fieldset class="group" aria-describedby="{id}-protein">
    <legend>Protein</legend>
    <p class="hint whole" id="{id}-protein">
      Grams a day for each kg of you that isn't fat. More protein leaves fewer carbs.
      Blank goes back to 1.8.
    </p>
    <div class="pair">
      {@render field("protein_low", "Protein", "g per kg")}
      {@render field("protein_high", "Protein, up to", "g per kg")}
    </div>
  </fieldset>
  {@render field(
    "fat_floor",
    "Least fat",
    "g per kg",
    "Grams a day for each kg of you that isn't fat. The usual advice is partly about your body making its own sex hormones, so it can be lower if yours come from medication. Blank goes back to 0.6.",
  )}
  {@render field(
    "fibre",
    "Least fibre",
    "g",
    "Grams a day. Leave it blank for no target.",
  )}
  <Choices
    label="How your food labels or app count carbs"
    options={[
      { value: "UK/EU", label: "UK and EU", note: "Fibre is separate from carbs." },
      { value: "US", label: "US", note: "Carbs include fibre." },
    ]}
    bind:value={typed.carb_style}
  />
  <fieldset class="group" aria-describedby="{id}-share">
    <legend>Share that isn't fat</legend>
    <p class="hint whole" id="{id}-share">
      How much of any weight you lose or gain isn't fat. The app uses it to follow your
      body fat between readings. Blank goes back to 15 to 25%.
    </p>
    <div class="pair">
      {@render field("lean_loss_low", "Share that isn't fat", "%")}
      {@render field("lean_loss_high", "Share that isn't fat, up to", "%")}
    </div>
  </fieldset>
  <label class="tick">
    <input type="checkbox" bind:checked={typed.use_scale} aria-describedby="{id}-scale">
    <span>Use my scale's body fat</span>
  </label>
  <p class="hint" id="{id}-scale">
    It comes before your own estimates, so turn this off if you trust those more. A DEXA
    comes before both. It uses the scale you've logged most recently. Home scales can be
    a long way out.
  </p>
</details>
