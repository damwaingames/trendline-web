<script lang="ts">
import { moveFocus } from "./arrows";
import type { Missing, Row } from "./measured";
import type { ChartName } from "./records";

type Props = {
  /** The id of its heading. */
  labelledby: string;
  rows: readonly (Row | Missing)[];
  /** Opens the chart of one. Clothing sizes don't have any. */
  onchart: (name: ChartName) => void;
};
let { labelledby, rows, onchart }: Props = $props();

/** The one that Tab goes to. The arrow keys go to the rest. */
let stop = $state<string>();
const charted = $derived(rows.filter((row) => "key" in row));
const first = $derived(
  charted.some(({ name }) => name === stop) ? stop : charted[0]?.name,
);
</script>

<div class="scroll">
  <table aria-labelledby={labelledby}>
    <thead>
      <tr>
        <th scope="col">Name</th>
        <th scope="col">Latest</th>
        <th scope="col">Day</th>
        <th scope="col">Since the time before</th>
        <th scope="col">Since the first</th>
      </tr>
    </thead>
    <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
    <tbody onkeydown={moveFocus}>
      {#each rows as row (row.name)}
        <tr>
          <th scope="row">
            {#if "key" in row && row.key}
              {const key = $derived(row.key)}
              <button
                type="button"
                tabindex={row.name === first ? 0 : -1}
                onfocus={() => {
                  stop = row.name;
                }}
                onclick={() => onchart(key)}
              >
                {row.name}
              </button>
            {:else}
              {row.name}
            {/if}
          </th>
          {#if "needs" in row}
            <td class="needs" colspan="4">{row.needs}</td>
          {:else}
            <td>{row.latest}</td>
            <td>{row.day}</td>
            <td>{row.changes[0]}</td>
            <td>{row.changes.at(-1)}</td>
          {/if}
        </tr>
      {/each}
    </tbody>
  </table>
</div>
