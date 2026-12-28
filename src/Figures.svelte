<script lang="ts">
type Props = { rows: { name: string; value: string }[] };
let { rows }: Props = $props();
</script>

<dl class="figures">
  {#each rows as { name, value } (name)}
    <div>
      <dt>{name}</dt>
      <dd>{value}</dd>
    </div>
  {/each}
</dl>
