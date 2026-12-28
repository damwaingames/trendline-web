<script lang="ts">
import type { Bars, Lines } from "./charts";
import { type Day, showDay } from "./days";

/** Everything that's on a graph, for anyone who can't see it or wants the numbers. */
type Props = { graph: Lines | Bars; now: Day };
let { graph, now }: Props = $props();
const id = $props.id();
let table = $state(false);
</script>

<details bind:open={table}>
  <summary>Show as a table</summary>
  {#if table}
    <!-- With large text on a small phone, it's wider than the screen. -->
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <!-- biome-ignore lint/a11y/noNoninteractiveTabindex: the keyboard has to scroll it -->
    <section class="wide" tabindex="0" aria-labelledby="{id}-caption">
      <table aria-labelledby="{id}-caption">
        <caption id="{id}-caption">
          {graph.caption}, latest first
        </caption>
        <thead>
          <tr>
            <th scope="col">Day</th>
            {#each graph.columns as { name } (name)}
              <th scope="col">{name}</th>
            {/each}
          </tr>
        </thead>
        <tbody>
          {#each graph.stops.toReversed() as n (n)}
            <tr>
              <th scope="row">{showDay(graph.days[n], now)}</th>
              {#each graph.columns as { name, cell } (name)}
                <td>{cell(n)}</td>
              {/each}
            </tr>
          {/each}
        </tbody>
      </table>
    </section>
  {/if}
</details>
