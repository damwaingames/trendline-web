<script lang="ts">
// Two rows can have the same name, as people name their own day types.
type Props = { rows: { name: string; value: string }[] };
let { rows }: Props = $props();
</script>

<dl class="figures">
  {#each rows as { name, value }}
    <div>
      <dt>{name}</dt>
      <dd>{value}</dd>
    </div>
  {/each}
</dl>
