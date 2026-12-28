<script lang="ts">
import ChangeDialog, { type Change } from "./ChangeDialog.svelte";
import { isSameName, WEEKDAYS, withoutType, withType } from "./calendar";
import Field from "./Field.svelte";
import { readExtra, typedNumber } from "./numbers";
import type { Calendar, DayType } from "./records";
import { saveCalendar } from "./storage";

type Props = {
  /** The one to change, or null to add one. */
  type: DayType | null;
  calendar: Calendar;
  onchanged: () => Promise<void>;
  onclose: (done: string) => void;
};
let { type, calendar, onchanged, onclose }: Props = $props();
const id = $props.id();

// It's made again each time it's opened, so it keeps what's typed.
// svelte-ignore state_referenced_locally
const [old, usual] = [type, calendar.usual_week];

let name = $state(old?.name ?? "");
let extra = $state(typedNumber(old?.extra_kcal ?? null));
let weekdays = $state(
  usual.flatMap((usual, n) => (old && usual === old.name ? [n] : [])),
);
let problems = $state<{ name?: string; extra?: string }>({});

function read(): Change | null {
  problems = {};
  const chosen = name.trim();
  if (!chosen) problems.name = "Give it a name, like Training.";
  else if (
    calendar.day_types.some(
      (other) => other.name !== old?.name && isSameName(other.name, chosen),
    )
  ) {
    problems.name = "There's already a day type with this name.";
  }
  const kcal = readExtra(extra);
  if ("problem" in kcal) problems.extra = kcal.problem;
  if (problems.name || "problem" in kcal) return null;
  const next = { name: chosen, extra_kcal: kcal.value, weekdays: [...weekdays] };
  return {
    save: () => saveCalendar((calendar) => withType(calendar, old?.name ?? null, next)),
    says: `Saved ${chosen}.`,
  };
}
</script>

<ChangeDialog
  title={old ? `Change ${old.name}` : "Add a day type"}
  {read}
  removal={old
    ? {
        question: `Remove ${old.name}? It also goes from your usual week, and from any dates you changed to it. Targets you've accepted stay as they are.`,
        save: () => saveCalendar((calendar) => withoutType(calendar, old.name)),
        says: `Removed ${old.name}.`,
      }
    : undefined}
  {onchanged}
  {onclose}
>
  <Field label="Name" type="text" bind:problem={problems.name} bind:value={name} />
  <Field
    label="Extra calories"
    suffix="kcal"
    whole
    hint="How much more than on a plain day. The week still averages the same, so other days get less."
    bind:problem={problems.extra}
    bind:value={extra}
  />
  <fieldset class="field">
    <legend>Usually on</legend>
    <div class="choices">
      {#each WEEKDAYS as weekday, n (weekday)}
        {const other = $derived(usual[n] === old?.name ? "" : usual[n])}
        <label>
          <input
            type="checkbox"
            value={n}
            bind:group={weekdays}
            aria-describedby={other ? `${id}-${n}` : undefined}
          >
          <span>{weekday}</span>
          {#if other}
            <span class="note" id="{id}-{n}">instead of {other}</span>
          {/if}
        </label>
      {/each}
    </div>
  </fieldset>
</ChangeDialog>
