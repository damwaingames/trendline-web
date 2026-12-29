<script lang="ts">
import BodyTable from "./BodyTable.svelte";
import { today } from "./days";
import { labelOf } from "./describe";
import {
  changesIn,
  type Missing,
  measuredLengths,
  measuredRatios,
  type Row,
  rowFor,
  sizeRows,
} from "./measured";
import type { Model } from "./model";
import { showList } from "./numbers";
import { type ChartName, LENGTHS, type Records } from "./records";
import ScaleReport from "./ScaleReport.svelte";
import { scalesIn } from "./scales";
import { wide } from "./wide";

type Props = Records & {
  model: Model;
  onchanged: () => Promise<void>;
  onchart: (name: ChartName) => void;
};
let { settings, days, renamed_scales, model, onchanged, onchart }: Props = $props();
const id = $props.id();
const now = today();

const trend = $derived(model.trend(days, settings.guess_kcal));
const lengths = $derived(measuredLengths(days, settings));
const measured = $derived(lengths.filter(({ values }) => values.length));
const missing = $derived(
  LENGTHS.filter((_, n) => !lengths[n].values.length).map(labelOf),
);
const ratios = $derived(measuredRatios(days, trend, settings));
const sizes = $derived(sizeRows(days, settings, now));
const scales = $derived(scalesIn(days, renamed_scales));
const hasBodyFat = $derived([...days.values()].some((day) => day.body_fat?.length));
</script>

{#snippet inRow(row: Row | Missing)}
  <span class="day">{row.name}</span>
  {#if "needs" in row}
    <span class="more"><span class="part">{row.needs}</span></span>
  {:else}
    <span>{row.latest}</span>
    <span class="more">
      {#each [row.day, ...changesIn(row)] as part}
        <span class="part">{part}</span>
      {/each}
    </span>
  {/if}
{/snippet}

{#snippet list(rows: (Row | Missing)[], labelledby: string)}
  {#if wide.current}
    <BodyTable {labelledby} {rows} {onchart} />
  {:else}
    <ul class="days">
      {#each rows as row (row.name)}
        <li>
          {#if "key" in row && row.key}
            {const key = $derived(row.key)}
            <button type="button" onclick={() => onchart(key)}>
              {@render inRow(row)}
            </button>
          {:else}
            <div class="row">{@render inRow(row)}</div>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
{/snippet}

<section class="card" aria-labelledby="{id}-lengths">
  <h2 id="{id}-lengths">Measurements</h2>
  {#if measured.length}
    {@render list(
      measured.map((each) => rowFor(each, now)),
      `${id}-lengths`,
    )}
    {#if missing.length}
      <p class="note">Not measured yet: {showList(missing)}.</p>
    {/if}
  {:else}
    <p>
      Nothing's measured yet. To add something, use
      <span class="narrow">More</span>
      <span class="only-wide">Macros, body fat and measurements</span>
      on the <a href="#home">main screen</a>.
    </p>
  {/if}
</section>

{#if measured.length || settings.height_cm !== null}
  <section class="card" aria-labelledby="{id}-ratios">
    <h2 id="{id}-ratios">Ratios and BMI</h2>
    {@render list(
      ratios.map((each) => rowFor(each, now)),
      `${id}-ratios`,
    )}
    {#if settings.height_cm === null}
      <p><a href="#settings">Add your height in settings</a></p>
    {/if}
  </section>
{/if}

{#if sizes.length}
  <section class="card" aria-labelledby="{id}-sizes">
    <h2 id="{id}-sizes">Clothing sizes</h2>
    <p>These are only a guide, as brands cut clothes differently.</p>
    {@render list(sizes, `${id}-sizes`)}
  </section>
{/if}

{#if scales.length}
  <ScaleReport
    {scales}
    {days}
    {renamed_scales}
    {settings}
    {trend}
    {model}
    {now}
    {onchanged}
  />
{:else if measured.length || hasBodyFat}
  <section class="card" aria-labelledby="{id}-scales">
    <h2 id="{id}-scales">Your scale's body fat</h2>
    <p>
      Log body fat from a scale to compare it with an estimate that follows your weight.
    </p>
  </section>
{/if}
