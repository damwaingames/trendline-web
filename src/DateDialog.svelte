<script lang="ts">
import ChangeDialog, { type Change } from "./ChangeDialog.svelte";
import Choices from "./Choices.svelte";
import { typeOn, usualType, weekdayOf, withDate } from "./calendar";
import { type Day, FIRST_DAY, isDay, LAST_DAY, showDay, today } from "./days";
import Field from "./Field.svelte";
import { showKcal } from "./numbers";
import type { Calendar } from "./records";
import { saveCalendar } from "./storage";

type Props = {
  /** The date to change, or null to choose one. */
  date: Day | null;
  calendar: Calendar;
  onchanged: () => Promise<void>;
  onclose: (done: string) => void;
};
let { date, calendar, onchanged, onclose }: Props = $props();
const now = today();

// It's made again each time it's opened, so it keeps what's typed.
// svelte-ignore state_referenced_locally
let on = $state(date ?? now);
let problem = $state<string>();

const isPossible = $derived(isDay(on) && on >= FIRST_DAY && on <= LAST_DAY);
const options = $derived.by(() => {
  if (!isPossible) return [];
  const usual = usualType(calendar, on);
  return [
    { type: null, label: `As usual for a ${weekdayOf(on)}: ${usual || "plain day"}` },
    ...calendar.day_types
      .filter(({ name }) => name !== usual)
      .map(({ name, extra_kcal }) => ({
        type: name,
        label: name,
        note: `${showKcal(extra_kcal)} extra`,
      })),
    ...(usual ? [{ type: "", label: "Plain day" }] : []),
  ];
});
/** Where what's saved is in those. Another date starts again from its own. */
let chosen = $derived.by(() => {
  const type = isPossible ? typeOn(calendar, on) : "";
  return String(
    Math.max(
      0,
      options.findIndex((option) => option.type === type),
    ),
  );
});

function read(): Change | null {
  if (!isPossible) {
    problem = "Choose a date from 1950 to 2099.";
    return null;
  }
  const { type } = options[Number(chosen)];
  const [day, what] = [on, type ?? usualType(calendar, on)];
  return {
    save: () => saveCalendar((calendar) => withDate(calendar, day, type)),
    says: `${showDay(day, now)} is ${what ? `now ${what}` : "now a plain day"}.`,
  };
}
</script>

<ChangeDialog
  title={date ? showDay(date, now) : "Change another date"}
  {read}
  {onchanged}
  {onclose}
>
  {#if !date}
    <Field
      label="Date"
      type="date"
      min={FIRST_DAY}
      max={LAST_DAY}
      bind:problem
      bind:value={on}
    />
  {/if}
  {#if isPossible}
    <Choices
      label="What kind of day is it?"
      options={options.map((option, n) => ({ ...option, value: String(n) }))}
      bind:value={chosen}
    />
  {/if}
</ChangeDialog>
