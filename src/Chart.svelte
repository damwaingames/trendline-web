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
import Spans from "./Spans.svelte";
import Tdee from "./Tdee.svelte";
import { wide } from "./wide";

type Props = {
  name: ChartName;
  about: About;
  eats_more?: boolean;
  large?: boolean;
  /** Only this time, for a page that has its own way to choose. */
  time?: Time;
  /** Opens it on the page for charts. */
  onopen?: () => void;
};
let { name, about, eats_more = false, large = false, time, onopen }: Props = $props();
const id = $props.id();

const SPANS: Time[] = ["1 month", "3 months", "Everything"];
const MORE_SPANS: Time[] = ["1 month", "3 months", "6 months", "1 year", "Everything"];
let span = $state<Time>("3 months");
const chart = $derived(chartOf(about, name, time ?? span));
const figure = $derived(/^(\S+) ?(.*)$/.exec(chart.figure));
/** The one they chose stays if there's only room for fewer now. */
const spans = $derived(
  wide.current
    ? MORE_SPANS
    : MORE_SPANS.filter((each) => SPANS.includes(each) || each === span),
);
const isLong = $derived(isMoreThan(SPANS[0], about.records.days, about.now));
/** One value has nothing to compare with, and it's in the text already. */
const drawn = ({ graph }: Chart) =>
  time || (graph?.stops.length ?? 0) > 1 ? graph : null;
const graph = $derived(drawn(chart));
/** It can have a graph in a longer time, if not in this one. */
const hasAny = $derived((graph ?? drawn(chartOf(about, name, "Everything"))) !== null);
</script>

{#snippet choices()}
  {#if !time && isLong && hasAny}
    <Spans
      label="{titleOf(name)}: how much to show"
      options={spans}
      bind:value={span}
    />
  {/if}
{/snippet}

<section class={["card", "chart", { large }]} aria-labelledby="{id}-title">
  <div class="head">
    <div>
      <h2 id="{id}-title">{titleOf(name)}</h2>
      {#if name === "tdee"}
        <Tdee {about} {eats_more} {large} />
      {:else if figure}
        <p class={["figure", { large }]}>{figure[1]} <span>{figure[2]}</span></p>
      {/if}
    </div>
    {#if wide.current && large}
      {@render choices()}
    {/if}
  </div>
  <!-- With room for them, a large chart has the facts under its graph instead. -->
  {#each chart.notes as { says, isFact } (says)}
    <p class={{ narrow: time && isFact }}>{says}</p>
  {/each}
  {#if time && chart.change}
    <p class="narrow">{chart.change}</p>
  {/if}
  {#if chart.needs}
    <p>{chart.needs}</p>
  {/if}
  {#if graph}
    <Graph title={titleOf(name)} {graph} now={about.now} />
  {/if}
  {#if !(wide.current && large)}
    {@render choices()}
  {/if}
  {#if time && chart.facts}
    <dl class="facts only-wide">
      {#each chart.facts as { name, value } (name)}
        <div>
          <dt>{name}</dt>
          <dd>{value}</dd>
        </div>
      {/each}
    </dl>
  {/if}
  {#if graph}
    <GraphTable {graph} now={about.now} />
  {/if}
  {#if onopen}
    <button type="button" class="quiet only-wide" onclick={onopen}>
      Open {titleOf(name)} in Charts
    </button>
  {/if}
</section>
