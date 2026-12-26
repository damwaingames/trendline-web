<script module lang="ts">
/** How many to show at first, and how many more each time. */
export const MORE = 30;
</script>

<script lang="ts">
import { tick } from "svelte";

type Props = {
  shown: number;
  total: number;
  /** Has a child for each one shown. */
  list: HTMLElement | undefined;
  /** What to focus in the first one it adds. */
  focus: "button" | "h3";
};
let { shown = $bindable(), total, list, focus }: Props = $props();

async function press() {
  const next = shown;
  shown += MORE;
  await tick();
  // This may have gone, and what it added is before it.
  list?.children[next]?.querySelector<HTMLElement>(focus)?.focus();
}
</script>

{#if total > shown}
  <button type="button" class="quiet" onclick={press}>Show more</button>
{/if}
