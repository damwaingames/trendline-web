<script lang="ts">
import { type Basis, goalRows } from "./basis";
import Figures from "./Figures.svelte";
import type { Settings } from "./records";

type Props = { settings: Settings; basis: Basis };
let { settings, basis }: Props = $props();
const id = $props.id();

const rows = $derived(goalRows(settings, basis));
</script>

{#if rows.length}
  <section class="card goals" aria-labelledby="{id}-goals">
    <h2 id="{id}-goals">Goals</h2>
    <Figures {rows} />
  </section>
{/if}
