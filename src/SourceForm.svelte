<script lang="ts">
import { tick } from "svelte";
import Choices from "./Choices.svelte";
import { type Day, isDay } from "./days";
import { named } from "./files";
import type { METHODS, Source, Span } from "./records";
import { showReadings } from "./sources";

type Props = {
  readings: ReadonlyMap<Day, Span>;
  /** The scale they've used most recently, if there's one. */
  device: string;
  /** Says what's wrong with the answer, if anything. null is to leave them out. */
  onanswer: (source: Source | null, until: Day) => Promise<string>;
  oncancel: () => void;
};
let { readings, device, onanswer, oncancel }: Props = $props();
const id = $props.id();

// It's made again for each stretch, so these only need to be right at first.
// svelte-ignore state_referenced_locally
const [dates, usual] = [[...readings.keys()].sort(), device];
const [first, last] = [dates[0], dates[dates.length - 1]];

type Method = (typeof METHODS)[number] | "skip";
let method = $state<Method | null>(null);
let scale = $state(usual);
let until = $state(last);
let problems = $state<{ method?: string; until?: string; scale?: string }>({});
let form: HTMLFormElement;

async function submit(event: SubmitEvent) {
  event.preventDefault();
  problems = {};
  if (!method) problems.method = "Choose one.";
  if (!isDay(until) || until < first) {
    problems.until = `Choose a day from ${named(first)} on.`;
  }
  if (method && !problems.until) {
    const source =
      method === "skip"
        ? null
        : { method, device: method === "scale" ? scale.trim() : "" };
    const problem = await onanswer(source, until);
    if (!problem) return;
    problems[method === "scale" ? "scale" : "method"] = problem;
  }
  await tick();
  form.querySelector<HTMLElement>(".wrong input")?.focus();
}
</script>

<p>
  The file has {showReadings(readings)}, and doesn't say where they came from. It
  matters, as a DEXA, a scale and an estimate can be a long way apart.
</p>
<form bind:this={form} onsubmit={submit} novalidate>
  <Choices
    label={dates.length === 1 ? "What was it?" : "What were they?"}
    options={[
      { value: "scale", label: "A scale" },
      { value: "dexa", label: "DEXA" },
      { value: "eye", label: "My own estimate" },
      { value: "skip", label: "Leave them out" },
    ]}
    bind:value={method}
    bind:problem={problems.method}
  />
  {#if method === "scale"}
    <div class={["field", { wrong: problems.scale }]}>
      <label for="{id}-scale">Which scale, and which mode?</label>
      <p class="hint" id="{id}-scale-hint">
        Each name is kept apart. Use a new one if it was reset or its mode changed.
      </p>
      <div class="box">
        <input
          id="{id}-scale"
          type="text"
          autocomplete="off"
          bind:value={scale}
          oninput={() => {
            problems.scale = undefined;
          }}
          aria-invalid={problems.scale ? "true" : undefined}
          aria-describedby="{id}-scale-hint {problems.scale
            ? `${id}-scale-problem`
            : ""}"
        >
      </div>
      <p class="problem" id="{id}-scale-problem" role="status">{problems.scale}</p>
    </div>
  {/if}
  {#if first !== last}
    <div class={["field", { wrong: problems.until }]}>
      <label for="{id}-until">Up to and including</label>
      <p class="hint" id="{id}-until-hint">
        If they weren't all from the same place, choose the last day that this was true.
        You're asked about the rest next.
      </p>
      <div class="box">
        <input
          id="{id}-until"
          type="date"
          min={first}
          max={last}
          bind:value={until}
          oninput={() => {
            problems.until = undefined;
          }}
          aria-invalid={problems.until ? "true" : undefined}
          aria-describedby="{id}-until-hint {problems.until
            ? `${id}-until-problem`
            : ""}"
        >
      </div>
      <p class="problem" id="{id}-until-problem" role="status">{problems.until}</p>
    </div>
  {/if}
  <div class="buttons">
    <button type="submit">Next</button>
    <button type="button" class="quiet" onclick={oncancel}>Cancel</button>
  </div>
</form>
