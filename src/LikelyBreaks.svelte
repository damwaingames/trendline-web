<script lang="ts">
import { tick } from "svelte";
import BreakDialog from "./BreakDialog.svelte";
import { hold } from "./busy";
import { withAnswers } from "./calendar";
import { addDays, daysBetween, showDay, today } from "./days";
import { breaksToAsk, whatChanges } from "./likely";
import type { Model } from "./model";
import { showCount, showList } from "./numbers";
import type { Break, Records } from "./records";
import { whyNotSaved } from "./saving";
import { saveCalendar } from "./storage";

type Props = {
  records: Records;
  model: Model;
  /** Whether it's on the import page, where nothing else says what a break is. */
  on_import?: boolean;
  onchanged: () => Promise<void>;
};
let { records, model, on_import = false, onchanged }: Props = $props();
const id = $props.id();
const now = today();
/** They may still be on one that ends this close to today. */
const RECENT = 3;

const trend = $derived(model.trend(records.days, records.settings.guess_kcal));
const about = $derived({ model, records, trend, today: now });
/** The newest first, as it's what decides when the next one is suggested. */
const asking = $derived(breaksToAsk(records, trend, now).reverse());
const only = $derived(asking.length === 1 ? asking[0] : null);

let ticked = $state<string[]>([]);
const chosen = $derived(asking.filter(({ first }) => ticked.includes(first)));
$effect(() => (chosen.length ? hold() : undefined));
const changes = $derived(
  only
    ? whatChanges(about, [only], "If you say yes")
    : whatChanges(about, chosen, "If you save what you've ticked"),
);

/** The one they're choosing other dates for. */
let changing = $state.raw<Break | null>(null);
let problem = $state("");
/** What was done, until something else changes them. */
let said = $state({ what: "", over: "" });
const over = $derived(JSON.stringify(records.calendar));
let saying = $state<HTMLElement>();

const show = ({ first, last }: Break) =>
  `${showDay(first, now)} to ${showDay(last, now)}`;

async function say(what: string) {
  said = { what, over };
  await tick();
  saying?.focus();
}

/** Only for what they can see, in case another tab has changed something. */
async function save(isYes: (rest: Break) => boolean): Promise<string> {
  const seen = [asking, changes];
  await onchanged();
  if (!asking.length) return "There's nothing left to ask about.";
  if (JSON.stringify([asking, changes]) !== JSON.stringify(seen)) {
    return "Something here has changed since you opened this. Check it, then answer again.";
  }
  const [yes, no] = [asking.filter(isYes), asking.filter((rest) => !isYes(rest))];
  try {
    await saveCalendar((calendar) => withAnswers(calendar, yes, no, now));
  } catch (error) {
    return whyNotSaved(error, "Try again.", onchanged);
  }
  await onchanged();
  return yes.length
    ? `Saved your ${yes.length === 1 ? "break" : "breaks"} from ${showList(yes.map(show))}.`
    : `OK. The app won't ask about ${no.length === 1 ? "that" : "those"} again.`;
}

let busy = false;
async function answer(isYes: (rest: Break) => boolean) {
  // The second of two quick presses would be about something else.
  if (busy) return;
  busy = true;
  await say(await save(isYes));
  busy = false;
}

function submit() {
  if (chosen.length) return answer(({ first }) => ticked.includes(first));
  problem = "Tick any that were breaks, or choose None of them.";
}
</script>

{#if said.what && said.over === over}
  <p tabindex="-1" class="done" bind:this={saying}>{said.what}</p>
{/if}
{#if asking.length}
  <section class="question" aria-labelledby="{id}-question">
    <p id="{id}-question">
      <strong>
        {#if only}
          It looks like you ate more from {show(only)}. Was that a break?
        {:else}
          It looks like you ate more at {asking.length} different times. Were any of
          these breaks?
        {/if}
      </strong>
    </p>
    <p>
      {#if on_import}
        A break is time spent eating about as much as you burn, instead of less.
      {/if}
      A holiday can count as one.
    </p>
    {#if asking[0].last >= addDays(now, -RECENT)}
      <p>
        If you're still on {only ? "it" : "the first one"}, choose other dates and give
        the last day.
      </p>
    {/if}
    {#if only}
      <p>{changes}</p>
      <div class="buttons">
        <button type="button" onclick={() => answer(() => true)}>Yes</button>
        <button type="button" class="quiet" onclick={() => (changing = only)}>
          Yes, on other dates
        </button>
        <button type="button" class="quiet" onclick={() => answer(() => false)}>
          No
        </button>
      </div>
    {:else}
      <ul class="likely" aria-labelledby="{id}-question">
        {#each asking as rest (rest.first)}
          <li>
            <label class="tick">
              <input
                type="checkbox"
                value={rest.first}
                bind:group={ticked}
                onchange={() => {
                  problem = "";
                }}
              >
              <span>
                {show(rest)},
                {showCount(daysBetween(rest.first, rest.last) + 1, "day")}
              </span>
            </label>
            <button
              type="button"
              class="quiet"
              aria-label="Other dates for {show(rest)}"
              onclick={() => (changing = rest)}
            >
              Other dates
            </button>
          </li>
        {/each}
      </ul>
      <p role="status">{changes}</p>
      <p>The app won't ask again about any you leave unticked.</p>
      <div class="buttons">
        <button type="button" onclick={submit}>Save</button>
        <button type="button" class="quiet" onclick={() => answer(() => false)}>
          None of them
        </button>
      </div>
      <p class="problem" role="status">{problem}</p>
    {/if}
    {#if on_import}
      <p>You can also answer later, in <a href="#plan">Day types and breaks</a>.</p>
    {/if}
  </section>
{/if}

{#if changing}
  <BreakDialog
    rest={null}
    likely={changing}
    calendar={records.calendar}
    {onchanged}
    onclose={(done) => {
      changing = null;
      if (done) say(done);
    }}
  />
{/if}
