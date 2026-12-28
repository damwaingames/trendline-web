<script lang="ts">
import Chart from "./Chart.svelte";
import { type About, ALL_TIMES, GROUPS, type Time, titleOf } from "./charts";
import { today } from "./days";
import type { Model } from "./model";
import type { ChartName, Records } from "./records";
import { findTargets } from "./targets";

type Props = Records & { model: Model; name: ChartName; time: Time };
let { model, name = $bindable(), time = $bindable(), ...records }: Props = $props();
const id = $props.id();
const now = today();

const trend = $derived(model.trend(records.days, records.settings.guess_kcal));
const about = $derived<About>({ records, trend, model, now });
const targets = $derived(findTargets(model, records, trend, now));
</script>

<div class="find">
  <div class="field">
    <label for="{id}-chart">Chart</label>
    <div class="box">
      <select id="{id}-chart" bind:value={name}>
        {#each GROUPS as { label, names } (label)}
          <optgroup {label}>
            {#each names as name (name)}
              <option value={name}>{titleOf(name)}</option>
            {/each}
          </optgroup>
        {/each}
      </select>
    </div>
  </div>
  <div class="field">
    <label for="{id}-time">Time</label>
    <div class="box">
      <select id="{id}-time" bind:value={time}>
        {#each ALL_TIMES as time (time)}
          <option>{time}</option>
        {/each}
      </select>
    </div>
  </div>
</div>

{#key name}
  <Chart
    {name}
    {about}
    {time}
    eats_more={targets.kind === "ready" && targets.eats_more_unlogged}
    large
  />
{/key}

<p class="buttons">
  <a class="button quiet" href="#choose">Choose what's on the main screen</a>
</p>
