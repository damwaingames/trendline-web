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
  scalesIn,
  sourcesIn,
  type Typed,
  textIn,
} from "./boxes";
import { inTitle, labelOf, showSource } from "./describe";
import Field from "./Field.svelte";
import { LENGTHS, NUTRIENTS, type Source } from "./records";

type Props = {
  sheet: Sheet;
  typed: Typed;
  problems: Problems;
  /** What goes after each heading, if the food is from another day. */
  weighed?: string;
  eaten?: string;
  ontype: (box: Box, text: string, source?: Source) => void;
};
let {
  sheet,
  typed,
  problems = $bindable(),
  weighed = "",
  eaten = "",
  ontype,
}: Props = $props();

// If something's typed in these, they still show after they've been to another page.
// svelte-ignore state_referenced_locally
let measuring = $state(LENGTHS.some((name) => typed[name]));
// svelte-ignore state_referenced_locally
let adding = $state(Boolean(typed[NEW_SCALE] || typed[NEW_READING]));
let lengths = $state<HTMLElement>();
let scale = $state<HTMLElement>();

const text = (box: Box) => textIn(sheet, typed, box);
const isMeasuring = $derived(measuring || LENGTHS.some((name) => savedIn(sheet, name)));
const scales = $derived(scalesIn(sheet.days));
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

<fieldset class="group">
  <legend>Macros and fibre{eaten}</legend>
  {#each NUTRIENTS as name (name)}
    {@render field(name, inTitle(labelOf(name)), "g")}
  {/each}
</fieldset>
<fieldset class="group">
  <legend>Body fat{weighed}</legend>
  {#each sources as source (fatBox("low", source))}
    {@render field(fatBox("low", source), labelled(source), "%", source)}
    {#if hasTop(source)}
      {@render field(
        fatBox("high", source),
        isOwn(source) ? "Up to, if it's a range" : `${labelled(source)}, up to`,
        "%",
        source,
      )}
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
{#if isMeasuring}
  <fieldset class="group" bind:this={lengths}>
    <legend>Measurements{weighed}</legend>
    {#each LENGTHS as name (name)}
      {@render field(name, inTitle(labelOf(name)), sheet.units.length_unit)}
    {/each}
  </fieldset>
{:else}
  <button type="button" class="quiet reveal" onclick={measure}>Measurements</button>
{/if}
