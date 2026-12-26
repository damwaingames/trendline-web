<script lang="ts">
import { tick } from "svelte";
import { addDays, type Day, showDay, today } from "./days";
import type { Model } from "./model";
import { showKcal, USUAL_FLOOR } from "./numbers";
import PastWeekDetails from "./PastWeekDetails.svelte";
import { type Confirming, pastWeeks, type Stretch, suggestStretches } from "./past";
import type { Days, Settings, Week } from "./records";
import StretchDialog from "./StretchDialog.svelte";
import { waitEnds } from "./targets";

type Props = {
  days: Days;
  settings: Settings;
  weeks: readonly Week[];
  model: Model;
  /** null until they've changed or confirmed something. */
  confirming: Confirming | null;
};
let { days, settings, weeks, model, confirming = $bindable() }: Props = $props();
const id = $props.id();
const now = today();

const MORE = 30;
let shown = $state(MORE);
let open = $state.raw<{ at: number | null } | null>(null);
let status = $state("");
let add = $state<HTMLButtonElement>();
let results = $state<HTMLElement>();
let list = $state<HTMLElement>();

const first = $derived(waitEnds(days, now));
const isReady = $derived(first !== null && addDays(first, 6) < now);
const logged = $derived([...days].sort(([a], [b]) => (a < b ? -1 : 1)));
const stretches = $derived(
  confirming?.stretches ?? suggestStretches(settings, weeks, now),
);
const editing = $derived(open && open.at !== null ? stretches[open.at] : null);
const found = $derived(
  confirming?.confirmed ? pastWeeks(model, days, stretches, now).reverse() : null,
);
const floor_kcal = $derived.by(() => {
  const plan = stretches.findLast(({ plan }) => plan.kind === "own")?.plan;
  return plan?.kind === "own" ? plan.floor_kcal : USUAL_FLOOR;
});

function weightOn(day: Day | null): number | null {
  const weighed = logged.filter(([, { weight_kg }]) => weight_kg !== null);
  const last = day ? weighed.findLast(([on]) => on <= day) : undefined;
  return (last ?? weighed[0])?.[1].weight_kg ?? null;
}

function sayWhen({ from }: Stretch): string {
  if (from) return `From ${showDay(from, now)}`;
  return stretches.length > 1 ? "At first" : "The whole time";
}

function sayPlan(plan: Stretch["plan"]): string {
  if (plan.kind === "supervised") return "on a medically supervised diet";
  const floor = `with a floor of ${showKcal(plan.floor_kcal)}`;
  return plan.goal === "stay"
    ? `stay about the same, ${floor}`
    : `${plan.goal} ${plan.rate}% a week, ${floor}`;
}

/** The weeks go, as they're for what it said before. */
function change(to: Stretch[], says: string) {
  status = found ? `${says} Choose Show the weeks to see them again.` : says;
  const inOrder = to.sort((a, b) => ((a.from ?? "") < (b.from ?? "") ? -1 : 1));
  confirming = { stretches: inOrder, confirmed: false };
  shown = MORE;
}

function put(stretch: Stretch) {
  const others = stretches.filter((old) => old !== editing);
  const from = stretch.from ? `from ${showDay(stretch.from, now)}, ` : "";
  const what = editing ? "Changed" : "Added";
  change([...others, stretch], `${what}: ${from}${sayPlan(stretch.plan)}.`);
}

function edit(at: number | null) {
  status = "";
  open = { at };
}

async function remove(at: number) {
  const gone = stretches[at];
  const left = stretches.filter((_, n) => n !== at);
  change(
    left.map((stretch, n) => (n ? stretch : { ...stretch, from: null })),
    `Removed: ${sayPlan(gone.plan)}.`,
  );
  await tick();
  // The button they pressed has gone.
  add?.focus();
}

async function closed() {
  open = null;
  await tick();
  // After a change of date, the button they pressed has gone.
  if (document.activeElement === document.body) add?.focus();
}

async function show() {
  confirming = { stretches, confirmed: true };
  await tick();
  results?.focus();
}

async function showMore() {
  const next = shown;
  shown += MORE;
  await tick();
  // The button may have gone, and what it added is before it.
  list?.children[next]?.querySelector("h3")?.focus();
}
</script>

<p>
  This is the target trendline would have given you each week, next to what you ate.
  Each one only uses what you'd logged by then. If you'd eaten what it said, later weeks
  would have been different too.
</p>
<p>It's only to look at. Nothing here is saved, and it doesn't change your targets.</p>

{#if !isReady}
  <p>
    This needs three weeks of weight and food, then a week that's over. You can
    <a href="#import">import entries</a>
    from before you used this app.
  </p>
{:else}
  <section class="card" aria-labelledby="{id}-stretches">
    <h2 id="{id}-stretches">What you were aiming for</h2>
    <p>
      Check this is right first. If your goal, rate or floor changed, add when. For a
      break, add a change to "Stay about the same", then another for when it ended.
    </p>
    <ul class="stretches">
      {#each stretches as stretch, at (stretch.from)}
        <li>
          <p id="{id}-{at}">
            <strong>{sayWhen(stretch)}:</strong>
            {sayPlan(stretch.plan)}
          </p>
          <div class="buttons">
            <button
              type="button"
              class="quiet"
              aria-describedby="{id}-{at}"
              onclick={() => edit(at)}
            >
              Change
            </button>
            {#if stretches.length > 1}
              <button
                type="button"
                class="quiet"
                aria-describedby="{id}-{at}"
                onclick={() => remove(at)}
              >
                Remove
              </button>
            {/if}
          </div>
        </li>
      {/each}
    </ul>
    <div class="buttons">
      <button type="button" class="quiet" bind:this={add} onclick={() => edit(null)}>
        Add a change
      </button>
      {#if !found}
        <button type="button" onclick={show}>Show the weeks</button>
      {/if}
    </div>
    <p class="status" role="status">{status}</p>
  </section>
{/if}

{#if isReady && first && found}
  <section class="card" aria-labelledby="{id}-weeks">
    <h2 id="{id}-weeks" tabindex="-1" bind:this={results}>Week by week</h2>
    <p>
      The first one starts on {showDay(first, now)}, after three weeks of weight and
      food.
    </p>
    {#if weeks.length}
      <p>
        These are worked out again, so they can differ from the targets you accepted
        here.
      </p>
    {/if}
    <ul class="weeks" bind:this={list}>
      {#each found.slice(0, shown) as week (week.start)}
        <li><PastWeekDetails {week} unit={settings.unit} {now} /></li>
      {/each}
    </ul>
    {#if found.length > shown}
      <button type="button" class="quiet" onclick={showMore}>Show more</button>
    {/if}
  </section>
{/if}

{#if open}
  <StretchDialog
    stretch={editing}
    {floor_kcal}
    first={addDays(logged[0][0], 1)}
    last={addDays(now, -1)}
    taken={stretches.flatMap(({ from }, n) => (from && n !== open?.at ? [from] : []))}
    unit={settings.unit}
    {weightOn}
    ondone={put}
    onclose={closed}
  />
{/if}
