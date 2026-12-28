<script lang="ts">
type Props = {
  label: string;
  value: string;
  suffix?: string;
  hint?: string;
  /** It goes once they type, so that the same thing is announced if it's still wrong. */
  problem?: string;
  /** What to type. It's a decimal unless it says. */
  whole?: boolean;
  type?: "text" | "date";
  /** The first and last dates to offer. */
  min?: string;
  max?: string;
  /** What to suggest while they type. */
  suggestions?: string[];
};
let {
  label,
  value = $bindable(),
  suffix,
  hint,
  problem = $bindable(),
  whole = false,
  type,
  min,
  max,
  suggestions = [],
}: Props = $props();
const id = $props.id();
const described = $derived(
  [suffix && `${id}-suffix`, hint && `${id}-hint`, problem && `${id}-problem`]
    .filter(Boolean)
    .join(" "),
);
</script>

<div class={["field", { wrong: problem }]}>
  <label for={id}>{label}</label>
  {#if hint}
    <p class="hint" id="{id}-hint">{hint}</p>
  {/if}
  <div class="box">
    <input
      {id}
      type={type ?? "text"}
      {min}
      {max}
      inputmode={type ? undefined : whole ? "numeric" : "decimal"}
      autocomplete="off"
      list={suggestions.length ? `${id}-suggestions` : undefined}
      bind:value
      oninput={() => {
        problem = undefined;
      }}
      aria-invalid={problem ? "true" : undefined}
      aria-describedby={described || undefined}
    >
    {#if suggestions.length}
      <datalist id="{id}-suggestions">
        {#each suggestions as value (value)}
          <option {value}></option>
        {/each}
      </datalist>
    {/if}
    {#if suffix}
      <span id="{id}-suffix">{suffix}</span>
    {/if}
  </div>
  <p class="problem" id="{id}-problem" role="status">{problem}</p>
</div>
