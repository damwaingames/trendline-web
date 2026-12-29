<script lang="ts">
import { moveFocus } from "./arrows";
import Chart from "./Chart.svelte";
import { type About, ALL_TIMES, GROUPS, latestOf, type Time, titleOf } from "./charts";
import { today } from "./days";
import type { Model } from "./model";
import type { ChartName, Records } from "./records";
import Spans from "./Spans.svelte";
import { findTargets } from "./targets";
import { roomBeside } from "./wide";

type Props = Records & { model: Model; name: ChartName; time: Time };
let { model, name = $bindable(), time = $bindable(), ...records }: Props = $props();
const id = $props.id();
const now = today();

const trend = $derived(model.trend(records.days, records.settings.guess_kcal));
const about = $derived<About>({ records, trend, model, now });
const latest = $derived(roomBeside.current ? latestOf(about) : null);
const targets = $derived(findTargets(model, records, trend, now));
</script>

<div class="charting">
  {#if latest}
    <div class="tools large">
      <Spans label="Time" options={ALL_TIMES} bind:value={time} />
    </div>
    <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
    <fieldset class="card picks" aria-label="Chart" onkeydown={moveFocus}>
      {#each GROUPS as { label, names } (label)}
        <h2>{label}</h2>
        {#each names as each (each)}
          <button
            type="button"
            tabindex={each === name ? 0 : -1}
            aria-pressed={each === name}
            onclick={() => {
              name = each;
            }}
          >
            {titleOf(each)}
            <span>{latest.get(each)}</span>
          </button>
        {/each}
      {/each}
    </fieldset>
  {:else}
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
  {/if}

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
</div>
