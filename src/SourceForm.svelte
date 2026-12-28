<script lang="ts">
import { tick } from "svelte";
import Choices from "./Choices.svelte";
import { type Day, isDay } from "./days";
import Field from "./Field.svelte";
import { named } from "./files";
import type { METHODS, Source, Span } from "./records";

type Props = {
  readings: ReadonlyMap<Day, Span>;
  /** The scale they've used most recently, if there's one. */
  device: string;
  /** Says what's wrong with the answer, if anything. null is to leave them out. */
  onanswer: (source: Source | null, until: Day) => Promise<string>;
  oncancel: () => void;
};
let { readings, device, onanswer, oncancel }: Props = $props();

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
    <Field
      label="Which scale, and which mode?"
      type="text"
      hint="Each name is kept apart. Use a new one if it was reset or its mode changed."
      bind:problem={problems.scale}
      bind:value={scale}
    />
  {/if}
  {#if first !== last}
    <Field
      label="Up to and including"
      type="date"
      min={first}
      max={last}
      hint="If they weren't all from the same place, choose the last day that this was true. You're asked about the rest next."
      bind:problem={problems.until}
      bind:value={until}
    />
  {/if}
  <div class="buttons">
    <button type="submit">Next</button>
    <button type="button" class="quiet" onclick={oncancel}>Cancel</button>
  </div>
</form>
