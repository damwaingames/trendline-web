<script lang="ts" generics="Value extends string">
type Props = {
  label: string;
  options: { value: Value; label: string; note?: string }[];
  value: Value | null;
  problem?: string;
  inline?: boolean;
};
let {
  label,
  options,
  value = $bindable(),
  problem = $bindable(),
  inline = false,
}: Props = $props();
const id = $props.id();
</script>

<fieldset
  class={["field", { wrong: problem }]}
  aria-describedby={problem ? `${id}-problem` : undefined}
>
  <legend>{label}</legend>
  <div
    class={["choices", { inline }]}
    onchange={() => {
      problem = undefined;
    }}
  >
    {#each options as option (option.value)}
      <label>
        <input type="radio" name={id} value={option.value} bind:group={value}>
        <span>{option.label}</span>
        {#if option.note}
          <span class="note">{option.note}</span>
        {/if}
      </label>
    {/each}
  </div>
  <p class="problem" id="{id}-problem" role="status">{problem}</p>
</fieldset>
