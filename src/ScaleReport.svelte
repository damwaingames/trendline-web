<script lang="ts">
import { type Compared, compareScales, findStart, type Moved } from "./compare";
import { showDay } from "./days";
import Figures from "./Figures.svelte";
import type { Model, TrendDay } from "./model";
import { round, showNumber, showSpan } from "./numbers";
import RenameDialog from "./RenameDialog.svelte";
import type { Days, Rename, Settings } from "./records";

type Props = {
  /** Every scale, with the one the app goes by first. */
  scales: string[];
  days: Days;
  renamed_scales: readonly Rename[];
  settings: Settings;
  trend: readonly TrendDay[];
  model: Model;
  now: string;
  onchanged: () => Promise<void>;
};
let { scales, days, renamed_scales, settings, trend, model, now, onchanged }: Props =
  $props();
const id = $props.id();

let renaming = $state<string | null>(null);
let status = $state<{ device: string; says: string }>();

function closed(says: string, device: string) {
  renaming = null;
  status = { device, says };
}

const start = $derived(findStart(model, days, settings.macros, trend));
const compared = $derived(
  start && compareScales(model, scales, days, settings.macros, trend, start),
);
const each = $derived<(Compared | { device: string })[]>(
  compared ?? scales.map((device) => ({ device })),
);

const VERDICTS = {
  opposite: "The scale and the estimate moved in opposite directions.",
  same: "The scale moved about as much as the estimate.",
  barely: "The scale barely moved, while the estimate did.",
  less: "The scale moved less than the estimate.",
  more: "The scale moved more than the estimate.",
};

function show({ start, now, change }: Moved): string {
  const how = change
    ? `${change > 0 ? "up" : "down"} ${showNumber(Math.abs(change), 1)}`
    : "no change";
  return `${showNumber(start, 1)}% to ${showNumber(now, 1)}%, ${how}`;
}

function apart(points: number): string {
  const rounded = round(points, 1);
  if (!rounded) return "the same";
  return `${showNumber(Math.abs(rounded), 1)} points ${rounded > 0 ? "higher" : "lower"}`;
}
</script>

<section class="card" aria-labelledby="{id}-scales">
  <h2 id="{id}-scales">Your scale's body fat</h2>
  {#if start}
    <p>
      This compares each scale with an estimate that starts from your
      {start.method === "dexa" ? "DEXA" : "estimate"}
      on {showDay(start.day, now)} and follows your weight. It assumes
      {showSpan(settings.macros.lean_loss)} of any weight you lose or gain isn't fat.
    </p>
  {:else}
    <p>
      To see how it compares, log
      {trend.length ? "a DEXA or an estimate" : "a weigh-in"}.
    </p>
  {/if}
  <!-- By place, as a new name doesn't change that. Focus goes back to the button. -->
  {#each each as scale, n (n)}
    <section class="scale" aria-labelledby="{id}-{n}">
      <div class="titled">
        <h3 id="{id}-{n}">{scale.device || "Unnamed scale"}</h3>
        <button
          type="button"
          class="quiet"
          aria-label="Rename {scale.device || "Unnamed scale"}"
          onclick={() => {
            status = undefined;
            renaming = scale.device;
          }}
        >
          Rename
        </button>
      </div>
      <p class="status" role="status">
        {status?.device === scale.device ? status.says : ""}
      </p>
      {#if "first" in scale}
        {const { first, last, moved, dexas } = $derived(scale)}
        <p>
          {showDay(first, now)}
          to {showDay(last, now)}
        </p>
        {#if moved}
          <Figures
            rows={[
              { name: "Scale", value: show(moved.scale) },
              { name: "Estimate", value: show(moved.estimate) },
            ]}
          />
          <p>{VERDICTS[moved.verdict]}</p>
          {#if moved.verdict === "same"}
            <p>It reads {apart(moved.scale.now - moved.estimate.now)} now.</p>
          {/if}
        {:else}
          <p>It's too soon to compare. That takes two weeks of readings.</p>
        {/if}
        {#if dexas.length}
          <p>Next to a DEXA, which is the strongest check:</p>
          <ul>
            {#each dexas as { day, gap } (day)}
              <li>{showDay(day, now)}: {apart(gap)}</li>
            {/each}
          </ul>
        {/if}
      {/if}
    </section>
  {/each}
</section>

{#if renaming !== null}
  <RenameDialog
    device={renaming}
    {scales}
    {renamed_scales}
    {onchanged}
    onclose={closed}
  />
{/if}
