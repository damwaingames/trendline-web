<script lang="ts">
type Props = {
  label: string;
  value: string;
  suffix: string;
  hint?: string;
  /** It goes once they type, so that the same thing is announced if it's still wrong. */
  problem?: string;
  whole?: boolean;
};
let {
  label,
  value = $bindable(),
  suffix,
  hint,
  problem = $bindable(),
  whole = false,
}: Props = $props();
const id = $props.id();
</script>

<div class={["field", { wrong: problem }]}>
  <label for={id}>{label}</label>
  {#if hint}
    <p class="hint" id="{id}-hint">{hint}</p>
  {/if}
  <div class="box">
    <input
      {id}
      type="text"
      inputmode={whole ? "numeric" : "decimal"}
      autocomplete="off"
      bind:value
      oninput={() => {
        problem = undefined;
      }}
      aria-invalid={problem ? "true" : undefined}
      aria-describedby="{id}-suffix {hint ? `${id}-hint` : ""} {problem
        ? `${id}-problem`
        : ""}"
    >
    <span id="{id}-suffix">{suffix}</span>
  </div>
  <p class="problem" id="{id}-problem" role="status">{problem}</p>
</div>
