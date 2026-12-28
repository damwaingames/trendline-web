<script lang="ts">
import type { Time } from "./charts";

type Props = { label: string; options: readonly Time[]; value: Time };
let { label, options, value = $bindable() }: Props = $props();
</script>

<fieldset class="buttons spans" aria-label={label}>
  {#each options as each (each)}
    <button
      type="button"
      class="quiet"
      aria-pressed={value === each}
      onclick={() => {
        value = each;
      }}
    >
      {each}
    </button>
  {/each}
</fieldset>
