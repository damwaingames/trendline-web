<script lang="ts">
import { hold } from "./busy";

type Props = {
  label: string;
  /** What's wrong with the last one they chose. */
  problem: string;
  onchoose: (file: File) => void;
};
let { label, problem, onchoose }: Props = $props();
const id = $props.id();

let picker: HTMLInputElement;
// Choosing a file puts the page out of sight on a phone, which isn't a time to reload. Nor
// is any time after that, until they leave the page.
let choosing = $state(false);
$effect(() => (choosing ? hold() : undefined));

export const focus = () => picker.focus();
</script>

<div class="field">
  <label for="{id}-file">{label}</label>
  <input
    id="{id}-file"
    type="file"
    bind:this={picker}
    onclick={() => {
      choosing = true;
      // So that choosing the same file again still counts.
      picker.value = "";
    }}
    onchange={() => {
      // They can drop a file on it without clicking.
      choosing = true;
      const file = picker.files?.[0];
      if (file) onchoose(file);
    }}
    aria-describedby="{id}-problem"
  >
  <div id="{id}-problem" role="alert">
    {#if problem}
      <p class="problem">{problem}</p>
    {/if}
  </div>
</div>
