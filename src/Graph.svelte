<script lang="ts">
import { type Day, showDay } from "./days";
import type { TrendDay } from "./model";
import { KG_PER, showWeight } from "./numbers";
import type { Unit } from "./records";

type Props = { trend: readonly TrendDay[]; unit: Unit; now: Day };
let { trend, unit, now }: Props = $props();
const id = $props.id();

const SPANS = [
  { label: "1 month", days: 30 },
  { label: "3 months", days: 91 },
  { label: "Everything", days: Number.POSITIVE_INFINITY },
];
let span = $state(91);
let chosen = $state<Day | null>(null);
let table = $state(false);

const days = $derived(trend.slice(-span));
const last = $derived(days.length - 1);
const found = $derived(days.findIndex(({ date }) => date === chosen));
const at = $derived(found === -1 ? last : found);

const plain = (kg: number) => showWeight(kg, unit, 1).replace(` ${unit}`, "");
const weighIn = ({ weight_kg, left_out }: TrendDay) =>
  weight_kg === null
    ? "No weigh-in"
    : `Weigh-in ${showWeight(weight_kg, unit, 1)}${left_out ? ", left out" : ""}`;

// Measured, so that text is the size they've set and lines are the same everywhere.
let width = $state(0);
let height = $state(0);
let gutter = $state(0);
let line = $state(0);
const PAD = 8;

/** Weights in their unit. Those left out don't change the scale, so a typo can't. */
const ticks = $derived.by(() => {
  const used = days.flatMap(({ trend_kg, weight_kg, left_out }) =>
    weight_kg === null || left_out ? [trend_kg] : [trend_kg, weight_kg],
  );
  const low = Math.min(...used) / KG_PER[unit];
  const high = Math.max(...used) / KG_PER[unit];
  // At least this much from top to bottom, so everyday changes don't look large.
  const spare = Math.max(0, (unit === "kg" ? 2 : 4) - (high - low)) / 2;
  const step =
    [0.5, 1, 2, 5, 10, 20, 50, 100].find(
      (size) => (high - low + 2 * spare) / size <= 4,
    ) ?? 200;
  const first = Math.floor((low - spare) / step);
  const count = Math.ceil((high + spare) / step) - first;
  return Array.from({ length: count + 1 }, (_, n) => (first + n) * step);
});
const label = $derived((tick: number) =>
  tick.toFixed(ticks.some((one) => one % 1) ? 1 : 0),
);

const left = $derived(gutter + PAD);
const x = $derived((n: number) => left + (n / last) * (width - left - PAD));
const y = $derived((kg: number) => {
  const [low, high] = [ticks[0], ticks[ticks.length - 1]];
  const inside = Math.min(high, Math.max(low, kg / KG_PER[unit]));
  const top = line / 2 + 2;
  return top + ((high - inside) / (high - low)) * (height - 2 * top);
});
const lines = $derived(ticks.map((tick) => ({ tick, down: y(tick * KG_PER[unit]) })));
const path = $derived(
  days
    .map(({ trend_kg }, n) => `${x(n).toFixed(1)},${y(trend_kg).toFixed(1)}`)
    .join(" "),
);
const weighed = $derived(
  days
    .map((day, n) => ({ ...day, x: x(n) }))
    .filter(({ weight_kg }) => weight_kg !== null)
    .map((day) => ({ ...day, y: y(day.weight_kg ?? 0) })),
);
// Not left to an {#if} for each day, as thousands of those can freeze Safari.
const dots = $derived(weighed.filter(({ left_out }) => !left_out));
const crosses = $derived(weighed.filter(({ left_out }) => left_out));

function choose(n: number) {
  chosen = days[Math.min(last, Math.max(0, n))].date;
}

function chooseAt({ clientX, currentTarget }: PointerEvent) {
  const { left: edge } = (currentTarget as HTMLElement).getBoundingClientRect();
  choose(Math.round(((clientX - edge - left) / (width - left - PAD)) * last));
}

// A finger going up or down is scrolling the page, which the browser takes over.
let touched: { x: number; y: number; dragging: boolean } | null = null;
let zooming = false;

function press(event: PointerEvent) {
  // Another finger is zooming in, until they've both gone.
  zooming = !event.isPrimary;
  if (zooming) return;
  touched =
    event.pointerType === "mouse"
      ? null
      : { x: event.clientX, y: event.clientY, dragging: false };
}

function move(event: PointerEvent) {
  if (zooming) return;
  if (touched && !touched.dragging) {
    const across = Math.abs(event.clientX - touched.x);
    touched.dragging = across > 4 && across > Math.abs(event.clientY - touched.y);
    if (!touched.dragging) return;
  }
  chooseAt(event);
}

function lift(event: PointerEvent) {
  if (!zooming) {
    chooseAt(event);
    // Not left to the browser, as Firefox doesn't for a finger.
    range.focus({ preventScroll: true });
  }
  letGo(event);
}

function letGo({ isPrimary }: PointerEvent) {
  if (!isPrimary) return;
  // Firefox moves its own slider once more just after this.
  setTimeout(() => {
    touched = null;
  });
}

let range: HTMLInputElement;

/** From the arrow keys, Home, End or a screen reader. */
function input() {
  // In Firefox a finger moves its own slider too, but not to the day that's under it.
  if (touched) range.value = String(at);
  else choose(range.valueAsNumber);
}

/** A week, instead of the browser's tenth of the graph. */
function key(event: KeyboardEvent) {
  // The key can come before the timer in letGo.
  touched = null;
  const by = { PageUp: 7, PageDown: -7 }[event.key];
  if (!by || event.ctrlKey || event.metaKey || event.altKey) return;
  event.preventDefault();
  choose(at + by);
}
</script>

<div class="graph">
  <p class="readout">
    <strong>{showDay(days[at].date, now)}</strong>
    <span>Trend {showWeight(days[at].trend_kg, unit, 1)}</span>
    <span>{weighIn(days[at])}</span>
  </p>
  <div class="plot" bind:clientWidth={width} bind:clientHeight={height}>
    <span
      class="widest"
      aria-hidden="true"
      bind:clientWidth={gutter}
      bind:clientHeight={line}
    >
      {label(ticks[ticks.length - 1])}
    </span>
    {#if width && gutter}
      <svg {width} {height} aria-hidden="true">
        {#each lines as { tick, down } (tick)}
          <line class="grid" x1={left} x2={width} y1={down} y2={down} />
          <text x={gutter} y={down} text-anchor="end" dominant-baseline="central">
            {label(tick)}
          </text>
        {/each}
        {#if found !== -1}
          <line class="chosen" x1={x(at)} x2={x(at)} y1="0" y2={height} />
        {/if}
        {#each dots as day (day.date)}
          <circle class="dot" cx={day.x} cy={day.y} r={days.length > 120 ? 2 : 3.5} />
        {/each}
        <polyline class="trend" points={path} />
        {#each crosses as day (day.date)}
          <path class="cross" d="M{day.x - 5},{day.y - 5}l10,10m0,-10l-10,10" />
        {/each}
        {#if found !== -1}
          <circle class="here" cx={x(at)} cy={y(days[at].trend_kg)} r="5" />
        {/if}
      </svg>
    {/if}
    <!-- Invisible, over the drawing. TalkBack can't move a slider made any other way. -->
    <input
      type="range"
      min="0"
      max={last}
      step="1"
      value={at}
      aria-label="Day on the graph"
      aria-valuetext="{showDay(days[at].date, now)}. Trend {showWeight(
        days[at].trend_kg,
        unit,
        1,
      )}. {weighIn(days[at])}."
      bind:this={range}
      oninput={input}
      onkeydown={key}
      onmousedown={(event) => {
        // Or the browser's own slider moves too.
        event.preventDefault();
      }}
      onpointerdown={press}
      onpointermove={move}
      onpointerup={lift}
      onpointercancel={letGo}
    >
  </div>
  <p class="ends">
    <span>{showDay(days[0].date, now)}</span>
    <span>{showDay(days[last].date, now)}</span>
  </p>

  <ul class="key">
    <li>
      <svg width="20" height="12" aria-hidden="true">
        <line class="trend" x1="1" x2="19" y1="6" y2="6" />
      </svg>
      Trend
    </li>
    <li>
      <svg width="12" height="12" aria-hidden="true">
        <circle class="dot" cx="6" cy="6" r="3.5" />
      </svg>
      Weigh-in
    </li>
    {#if crosses.length}
      <li>
        <svg width="12" height="12" aria-hidden="true">
          <path class="cross" d="M1,1l10,10m0,-10l-10,10" />
        </svg>
        Weigh-in left out of the trend, at the edge if it doesn't fit
      </li>
    {/if}
  </ul>

  {#if trend.length > SPANS[0].days}
    <fieldset class="buttons spans" aria-label="How much to show">
      {#each SPANS as { label, days } (label)}
        <button
          type="button"
          class="quiet"
          aria-pressed={span === days}
          onclick={() => {
            span = days;
          }}
        >
          {label}
        </button>
      {/each}
    </fieldset>
  {/if}

  <details bind:open={table}>
    <summary>Show as a table</summary>
    {#if table}
      <!-- With large text on a small phone, it's wider than the screen. -->
      <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
      <!-- biome-ignore lint/a11y/noNoninteractiveTabindex: the keyboard has to scroll it -->
      <section class="wide" tabindex="0" aria-labelledby="{id}-caption">
        <table aria-labelledby="{id}-caption">
          <caption id="{id}-caption">
            Trend and weigh-ins in {unit}, latest first
          </caption>
          <thead>
            <tr>
              <th scope="col">Day</th>
              <th scope="col">Trend</th>
              <th scope="col">Weigh-in</th>
            </tr>
          </thead>
          <tbody>
            {#each days.toReversed() as day (day.date)}
              <tr>
                <th scope="row">{showDay(day.date, now)}</th>
                <td>{plain(day.trend_kg)}</td>
                <td>
                  {day.weight_kg === null ? "" : plain(day.weight_kg)}
                  {day.left_out ? "(left out)" : ""}
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </section>
    {/if}
  </details>
</div>
