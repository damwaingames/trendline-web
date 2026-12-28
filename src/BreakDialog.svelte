<script lang="ts">
import ChangeDialog, { type Change } from "./ChangeDialog.svelte";
import { overlapping, withBreak, withoutAsking, withoutBreak } from "./calendar";
import { addDays, type Day, FIRST_DAY, isDay, LAST_DAY, showDay, today } from "./days";
import Field from "./Field.svelte";
import type { Break, Calendar } from "./records";
import { saveCalendar } from "./storage";

type Props = {
  /** The one to change, or null to add one. */
  rest: Break | null;
  /** The dates it asked about, if they're choosing others. It won't ask about them again. */
  likely?: Break;
  calendar: Calendar;
  onchanged: () => Promise<void>;
  onclose: (done: string) => void;
};
let { rest, likely, calendar, onchanged, onclose }: Props = $props();
const now = today();
const USUAL_DAYS = 14;

// It's made again each time it's opened, so it keeps what's typed.
// svelte-ignore state_referenced_locally
const old = rest;
// svelte-ignore state_referenced_locally
const { first: from = "", last: to = "" } = old ?? likely ?? {};
let first = $state(from);
let last = $state(to);
let problems = $state<{ first?: string; last?: string }>({});

const show = ({ first, last }: Break) =>
  `${showDay(first, now)} to ${showDay(last, now)}`;
const isPossible = (day: Day) => isDay(day) && day >= FIRST_DAY && day <= LAST_DAY;

function read(): Change | null {
  problems = {};
  if (!isPossible(first)) problems.first = "Choose a date from 1950 to 2099.";
  if (last && !isPossible(last)) problems.last = "Choose a date from 1950 to 2099.";
  if (problems.first || problems.last) return null;
  const next = { first, last: last || addDays(first, USUAL_DAYS - 1) };
  if (next.last < first) {
    problems.last = "This has to be on or after the first day.";
    return null;
  }
  const other = overlapping(calendar, next, old);
  if (other) {
    problems.first = `This overlaps your break from ${show(other)}.`;
    return null;
  }
  return {
    save: () =>
      saveCalendar((calendar) =>
        withBreak(
          likely ? withoutAsking(calendar, [likely]) : calendar,
          next,
          old,
          now,
        ),
      ),
    says: `Saved your break from ${show(next)}.`,
  };
}
</script>

<ChangeDialog
  title={old ? "Change this break" : "Add a break"}
  {read}
  removal={old
    ? {
        question: `Remove your break from ${show(old)}? Targets you've accepted stay as they are.`,
        save: () => saveCalendar((calendar) => withoutBreak(calendar, old)),
        says: `Removed your break from ${show(old)}.`,
      }
    : undefined}
  {onchanged}
  {onclose}
>
  <Field
    label="First day"
    type="date"
    min={FIRST_DAY}
    max={LAST_DAY}
    bind:problem={problems.first}
    bind:value={first}
  />
  <Field
    label="Last day"
    type="date"
    min={first || FIRST_DAY}
    max={LAST_DAY}
    hint="If you leave this blank, it's two weeks long."
    bind:problem={problems.last}
    bind:value={last}
  />
</ChangeDialog>
