<script lang="ts" generics="Value extends string | null">
type Props = {
  label: string;
  hint: string;
  options: { value: Value; label: string }[];
  value: Value;
};
let { label, hint, options, value = $bindable() }: Props = $props();
const id = $props.id();
</script>

<div class="field">
  <label for={id}>{label}</label>
  <p class="hint" id="{id}-hint">{hint}</p>
  <div class="box">
    <select {id} bind:value aria-describedby="{id}-hint">
      {#each options as { value, label } (value)}
        <option {value}>{label}</option>
      {/each}
    </select>
  </div>
</div>
