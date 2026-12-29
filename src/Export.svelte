<script lang="ts">
import { makeCsv } from "./csv";
import type { Day } from "./days";
import SaveButton from "./SaveButton.svelte";
import { readAll } from "./storage";

let { hasBreaks }: { hasBreaks: boolean } = $props();
const id = $props.id();

let heading: HTMLElement;
export const focus = () => heading.focus();

async function make(made: Day) {
  const { days, calendar } = await readAll();
  if (!days.size && !calendar.breaks.length) {
    return "Nothing's logged yet, so there's nothing to export.";
  }
  return makeCsv(days, calendar.breaks, made);
}
</script>

<section class="card" aria-labelledby="{id}-export">
  <h2 id="{id}-export" tabindex="-1" bind:this={heading}>Export as CSV</h2>
  <p>
    It's a file with everything you've logged, with weights in kg and measurements in
    cm. trendline's terminal app and spreadsheets can open it. It isn't a backup, as it
    has no settings or targets.
  </p>
  {#if hasBreaks}
    <p>
      It has your breaks too, so the terminal app has to be version 0.7.0 or newer to
      import it.
    </p>
  {/if}
  <SaveButton label="Export as CSV" what="CSV file" quiet {make} />
</section>
