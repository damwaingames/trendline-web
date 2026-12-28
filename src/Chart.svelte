<script lang="ts">
import {
  type About,
  type Chart,
  chartOf,
  isMoreThan,
  type Time,
  titleOf,
} from "./charts";
import Graph from "./Graph.svelte";
import GraphTable from "./GraphTable.svelte";
import type { ChartName } from "./records";
import Tdee from "./Tdee.svelte";

type Props = {
  name: ChartName;
  about: About;
  eats_more?: boolean;
  large?: boolean;
  /** Only this time, for a page that has its own way to choose. */
  time?: Time;
};
let { name, about, eats_more = false, large = false, time }: Props = $props();
const id = $props.id();

const SPANS: Time[] = ["1 month", "3 months", "Everything"];
let span = $state<Time>("3 months");
const chart = $derived(chartOf(about, name, time ?? span));
const figure = $derived(/^(\S+) ?(.*)$/.exec(chart.figure));
const isLong = $derived(isMoreThan(SPANS[0], about.records.days, about.now));
/** One value has nothing to compare with, and it's in the text already. */
const drawn = ({ graph }: Chart) =>
  time || (graph?.stops.length ?? 0) > 1 ? graph : null;
const graph = $derived(drawn(chart));
/** It can have a graph in a longer time, if not in this one. */
const hasAny = $derived((graph ?? drawn(chartOf(about, name, "Everything"))) !== null);
</script>

<section class="card" aria-labelledby="{id}-title">
  <h2 id="{id}-title">{titleOf(name)}</h2>
  {#if name === "tdee"}
    <Tdee {about} {eats_more} {large} />
  {:else if figure}
    <p class={["figure", { large }]}>{figure[1]} <span>{figure[2]}</span></p>
  {/if}
  {#each chart.notes as note (note)}
    <p>{note}</p>
  {/each}
  {#if time && chart.change}
    <p>{chart.change}</p>
  {/if}
  {#if chart.needs}
    <p>{chart.needs}</p>
  {/if}
  {#if graph}
    <Graph title={titleOf(name)} {graph} now={about.now} />
  {/if}
  {#if !time && isLong && hasAny}
    <fieldset class="buttons spans" aria-label="{titleOf(name)}: how much to show">
      {#each SPANS as each (each)}
        <button
          type="button"
          class="quiet"
          aria-pressed={span === each}
          onclick={() => {
            span = each;
          }}
        >
          {each}
        </button>
      {/each}
    </fieldset>
  {/if}
  {#if graph}
    <GraphTable {graph} now={about.now} />
  {/if}
</section>
