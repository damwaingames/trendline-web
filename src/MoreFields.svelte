<script lang="ts">
import { tick } from "svelte";
import {
  type Box,
  fatBox,
  NEW_READING,
  NEW_SCALE,
  type Problems,
  type Sheet,
  savedIn,
  sourcesIn,
  type Typed,
  textIn,
} from "./boxes";
import { inTitle, labelOf, showSource } from "./describe";
import Field from "./Field.svelte";
import { type Amount, LENGTHS, NUTRIENTS, type Source } from "./records";
import { scalesIn } from "./scales";

const WHOLE = LENGTHS.filter((name) => !/^(left|right)_/.test(name));
const SIDES = LENGTHS.filter((name) => name.startsWith("left_")).map((left) => [
  left,
  left.replace("left_", "right_") as Amount,
]);

type Props = {
  sheet: Sheet;
  typed: Typed;
  problems: Problems;
  /** Whether measurements have their boxes too. */
  measuring: boolean;
  /** What goes after each heading, if the food is from another day. */
  weighed?: string;
  eaten?: string;
  ontype: (box: Box, text: string, source?: Source) => void;
};
let {
  sheet,
  typed,
  problems = $bindable(),
  measuring = $bindable(),
  weighed = "",
  eaten = "",
  ontype,
}: Props = $props();

// If something's typed in these, they still show after they've been to another page.
$effect.pre(() => {
  if (LENGTHS.some((name) => typed[name] || savedIn(sheet, name))) measuring = true;
});
// svelte-ignore state_referenced_locally
let adding = $state(Boolean(typed[NEW_SCALE] || typed[NEW_READING]));
let lengths = $state<HTMLElement>();
let scale = $state<HTMLElement>();

const text = (box: Box) => textIn(sheet, typed, box);
const scales = $derived(scalesIn(sheet.days, sheet.renamed_scales));
/** The box for a scale with no name goes once they're naming their first one. */
const isNaming = $derived(adding && !scales.length);
const sources = $derived(
  sourcesIn(sheet, typed).filter(({ method }) => !isNaming || method !== "scale"),
);
const withoutBox = $derived(
  scales.filter(
    (name) =>
      name &&
      !sources.some(({ method, device }) => method === "scale" && device === name),
  ),
);

/** Unlike one from a file, which can have a name. */
const isOwn = ({ method, device }: Source) => method === "eye" && !device;
const labelled = (source: Source) =>
  isOwn(source) ? "My own estimate" : inTitle(showSource(source));
/** Only an estimate is usually a range, but a file can have one from anywhere. */
const hasTop = (source: Source) =>
  isOwn(source) ||
  savedIn(sheet, fatBox("high", source)) !== "" ||
  typed[fatBox("high", source)] !== undefined;

async function measure() {
  measuring = true;
  await tick();
  lengths?.querySelector("input")?.focus();
}

async function addScale() {
  adding = true;
  if (isNaming) {
    const unnamed: Source = { method: "scale", device: "" };
    ontype(NEW_READING, text(fatBox("low", unnamed)));
    ontype(fatBox("low", unnamed), "");
  }
  await tick();
  scale?.querySelector("input")?.focus();
}
</script>

{#snippet field(box: Box, label: string, suffix: string, source?: Source)}
  <Field
    {label}
    {suffix}
    bind:problem={problems[box]}
    bind:value={() => text(box), (value) => ontype(box, value, source)}
  />
{/snippet}

{#snippet length(name: Amount)}
  {@render field(name, inTitle(labelOf(name)), sheet.units.length_unit)}
{/snippet}

<div class="groups">
  <fieldset class="group">
    <legend>Macros and fibre{eaten}</legend>
    {#each NUTRIENTS as name (name)}
      {@render field(name, inTitle(labelOf(name)), "g")}
    {/each}
  </fieldset>
  <fieldset class="group">
    <legend>Body fat{weighed}</legend>
    {#each sources as source (fatBox("low", source))}
      {#if hasTop(source)}
        <div class="pair">
          {@render field(fatBox("low", source), labelled(source), "%", source)}
          {@render field(
            fatBox("high", source),
            isOwn(source) ? "Up to, if it's a range" : `${labelled(source)}, up to`,
            "%",
            source,
          )}
        </div>
      {:else}
        {@render field(fatBox("low", source), labelled(source), "%", source)}
      {/if}
    {/each}
    {#if adding}
      <div class="whole" bind:this={scale}>
        <Field
          label="Which scale, and which mode?"
          type="text"
          hint="Each name is kept apart. Use a new one if it was reset or its mode changed."
          suggestions={withoutBox}
          bind:problem={problems[NEW_SCALE]}
          bind:value={() => text(NEW_SCALE), (value) => ontype(NEW_SCALE, value)}
        />
        {@render field(NEW_READING, "What it said", "%")}
      </div>
    {:else}
      <div class="whole">
        <button type="button" class="quiet" onclick={addScale}>
          {scales.length ? "Another scale" : "Name the scale"}
        </button>
      </div>
    {/if}
  </fieldset>
  {#if measuring}
    <fieldset class="group" bind:this={lengths}>
      <legend>Measurements{weighed}</legend>
      {#each WHOLE as name (name)}
        {@render length(name)}
      {/each}
      {#each SIDES as pair (pair[0])}
        <div class="pair">
          {#each pair as name (name)}
            {@render length(name)}
          {/each}
        </div>
      {/each}
    </fieldset>
  {:else}
    <button type="button" class="quiet reveal" onclick={measure}>Measurements</button>
  {/if}
</div>
