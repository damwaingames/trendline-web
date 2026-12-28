<script lang="ts">
import { makeCsv } from "./csv";
import type { Day } from "./days";
import SaveButton from "./SaveButton.svelte";
import { readAll } from "./storage";

const id = $props.id();

let heading: HTMLElement;
export const focus = () => heading.focus();

async function make(made: Day) {
  const { days } = await readAll();
  if (!days.size) return "Nothing's logged yet, so there's nothing to export.";
  return makeCsv(days, made);
}
</script>

<section class="card" aria-labelledby="{id}-export">
  <h2 id="{id}-export" tabindex="-1" bind:this={heading}>Export as CSV</h2>
  <p>
    It's a file with everything you've logged, with weights in kg and measurements in
    cm. trendline's terminal app and spreadsheets can open it. It isn't a backup, as it
    has no settings or targets.
  </p>
  <SaveButton label="Export as CSV" what="CSV file" quiet {make} />
</section>
