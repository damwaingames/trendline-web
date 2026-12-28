<script lang="ts">
import type { Bars, Lines } from "./charts";
import { type Day, showDay } from "./days";
import { mean, showNumber } from "./numbers";
import { wide } from "./wide";

type Props = {
  title: string;
  graph: Lines | Bars;
  now: Day;
};
let { title, graph, now }: Props = $props();
const id = $props.id();

let chosen = $state<Day | null>(null);

const days = $derived(graph.days);
/** The days there's something to say about. The slider and the table skip the rest. */
const stops = $derived(graph.stops);
const last = $derived(stops.length - 1);
const found = $derived(stops.findIndex((n) => days[n] === chosen));
const at = $derived(found === -1 ? last : found);
const parts = $derived(
  graph.columns.map(({ says }) => says(stops[at])).filter(Boolean),
);

// Measured, so that text is the size they've set and lines are the same everywhere.
let width = $state(0);
let height = $state(0);
let gutter = $state(0);
let labels = $state(0);
const PAD = 8;

const each = $derived(graph.is === "bars" ? daysPerBar(width - gutter) : 1);
/** The averages of the days that share each bar, as long times don't have room. */
const bars = $derived.by(() => {
  if (graph.is !== "bars") return [];
  const { values, targets } = graph;
  return Array.from({ length: Math.ceil(days.length / each) }, (_, bar) => {
    const all = Array.from(
      { length: Math.min(each, days.length - bar * each) },
      (_, n) => bar * each + n,
    );
    const logged = all.filter((n) => values[n] !== null);
    // Without a target, a day can't count towards being over or under one.
    const both = logged.filter((n) => targets[n].length);
    const used = both.length ? both : logged;
    const aims = (logged.length ? used : all)
      .map((n) => targets[n])
      .filter((ends) => ends.length);
    return {
      value: used.length ? mean(used.map((n) => values[n] ?? 0)) : null,
      target: aims.length
        ? aims[0].map((_, end) => mean(aims.map((ends) => ends[end])))
        : [],
    };
  });
});
/** Enough for a bar and a gap, which fits three months on a phone. */
const LEAST_WIDE = 3;
function daysPerBar(room: number) {
  return Math.max(1, Math.ceil((days.length * LEAST_WIDE) / Math.max(1, room)));
}

/** About how many gaps there are between the lines across it. */
const gaps = $derived(wide.current ? Math.max(2, Math.floor(height / 70)) : 4);
const ticks = $derived.by(() => {
  let [low, high] = [0, 0];
  let spare = 0;
  if (graph.is === "bars") {
    for (const { value, target } of bars) high = Math.max(high, value ?? 0, ...target);
    high ||= 1;
  } else {
    const { points, dots, ranges, least } = graph;
    [low, high] = [Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY];
    for (const values of [points, dots?.values ?? [], ...(ranges?.ends ?? [])]) {
      for (const value of values) {
        if (value === null) continue;
        low = Math.min(low, value);
        high = Math.max(high, value);
      }
    }
    spare = Math.max(0, least - (high - low)) / 2;
  }
  const most = (high - low + 2 * spare) / gaps;
  const size = 10 ** Math.floor(Math.log10(most));
  const step = size * ([1, 2, 5].find((times) => size * times >= most) ?? 10);
  const first = Math.max(Math.floor((low - spare) / step), low < 0 ? -Infinity : 0);
  const count = Math.ceil((high + spare) / step) - first;
  const places = Math.max(0, -Math.floor(Math.log10(step) + 1e-9));
  return Array.from({ length: count + 1 }, (_, n) => {
    const value = (first + n) * step;
    return { value, label: showNumber(value, places) };
  });
});

const line = $derived(labels / ticks.length);
const left = $derived(gutter + PAD);
const room = $derived(width - left - PAD);
/** Bars need half a day's room at each end. A line starts and stops at its days. */
const x = $derived((n: number) => {
  if (graph.is === "bars") return left + ((n + 0.5) / days.length) * room;
  return days.length === 1 ? left + room / 2 : left + (n / (days.length - 1)) * room;
});
const y = $derived((value: number) => {
  const [low, high] = [ticks[0].value, ticks[ticks.length - 1].value];
  const inside = Math.min(high, Math.max(low, value));
  const top = line / 2 + 2;
  return top + ((high - inside) / (high - low)) * (height - 2 * top);
});
const fix = (value: number) => value.toFixed(1);
// One path for all of each kind, as thousands of elements are slow on a phone.
const marks = $derived((values: (number | null)[]) =>
  values.map((value, n) => (value === null ? "" : `M${fix(x(n))},${fix(y(value))}h0`)),
);
const path = $derived(
  graph.is === "line"
    ? graph.points
        .flatMap((value, n) =>
          value === null ? [] : [`${fix(x(n))},${fix(y(value))}`],
        )
        .join(" ")
    : "",
);
const crosses = $derived(
  graph.is === "line"
    ? (graph.aside?.values ?? []).map((value, n) =>
        value === null
          ? ""
          : `M${fix(x(n) - 5)},${fix(y(value) - 5)}l10,10m0,-10l-10,10`,
      )
    : [],
);
/** Each unbroken stretch of the likely range, along the top and back. */
const band = $derived.by(() => {
  if (graph.is !== "line" || !graph.ranges) return { area: "", edges: "" };
  const known = graph.ranges.ends.flatMap((ends, n) =>
    ends.length ? [{ ends, n }] : [],
  );
  const along = (end: number) =>
    known.map(({ ends, n }) => `${fix(x(n))},${fix(y(ends[end]))}`);
  const [low, high] = [along(0), along(1)];
  return {
    area: `M${[...high, ...low.toReversed()].join("L")}Z`,
    edges: `M${high.join("L")}M${low.join("L")}`,
  };
});

const across = $derived((bar: number) => {
  const wide = room / days.length;
  const from = left + bar * each * wide;
  return [from, Math.min(left + room, from + each * wide)];
});
const columns = $derived(
  bars
    .map(({ value }, n) => {
      if (value === null) return "";
      const [from, to] = across(n);
      const gap = to - from >= 8 ? 2 : 1;
      return `M${fix(from + gap / 2)},${fix(y(0))}V${fix(y(value))}H${fix(to - gap / 2)}V${fix(y(0))}Z`;
    })
    .join(""),
);
/** A step for each bar, joined up while there's a target. */
const targets = $derived.by(() => {
  const ends = Math.max(0, ...bars.map(({ target }) => target.length));
  let path = "";
  for (let end = 0; end < ends; end++) {
    let isOn = false;
    for (const [n, { target }] of bars.entries()) {
      const value = target[end];
      if (value !== undefined) {
        const [from, to] = across(n);
        path += `${isOn ? "V" : `M${fix(from)},`}${fix(y(value))}H${fix(to)}`;
      }
      isOn = value !== undefined;
    }
  }
  return path;
});

/** Where each break that shows starts and ends. */
const breaks = $derived.by(() => {
  const found: { from: number; to: number }[] = [];
  const half = days.length > 1 ? (x(1) - x(0)) / 2 : room / 2;
  for (const [n, isOn] of (graph.breaks ?? []).entries()) {
    if (!isOn) continue;
    const to = Math.min(left + room, x(n) + half);
    if (n && graph.breaks?.[n - 1]) found[found.length - 1].to = to;
    else found.push({ from: Math.max(left, x(n) - half), to });
  }
  return found;
});

/** Dates to put between the first and the last. A phone only has room for those. */
const between = $derived.by(() => {
  if (!wide.current) return [];
  // A date from another year has the year too. The first starts at the edge, and the rest
  // are around their day, so each needs one and a half times its width.
  const widest = days[0].slice(0, 4) === now.slice(0, 4) ? 8 : 10.5;
  const { fontSize } = getComputedStyle(document.documentElement);
  const parts = Math.floor(
    room / ((widest * 1.5 + 0.75) * Number.parseFloat(fontSize)),
  );
  if (parts < 3 || days.length <= parts * 2) return [];
  return Array.from({ length: parts - 1 }, (_, n) =>
    Math.round(((n + 1) / parts) * (days.length - 1)),
  );
});

/** What the readout is about, if it's a number that's on the graph. */
const here = $derived(graph.is === "line" ? graph.points[stops[at]] : null);

function choose(n: number) {
  chosen = days[stops[Math.min(last, Math.max(0, n))]];
}

/** The nearest stop to a day, or halfway between two. */
function nearest(day: number): number {
  const next = stops.findIndex((n) => n >= day);
  if (next === -1) return last;
  return next > 0 && day - stops[next - 1] < stops[next] - day ? next - 1 : next;
}

function chooseAt({ clientX, currentTarget }: PointerEvent) {
  const { left: edge } = (currentTarget as HTMLElement).getBoundingClientRect();
  const share = (clientX - edge - left) / room;
  choose(
    nearest(
      graph.is === "bars" ? share * days.length - 0.5 : share * (days.length - 1),
    ),
  );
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
  const next = nearest(stops[at] + by);
  // The next one can be further away than that.
  choose(next === at ? at + Math.sign(by) : next);
}
</script>

<div class="graph">
  <p class="readout">
    <strong>{showDay(days[stops[at]], now)}</strong>
    {#each parts as part}
      {" "}<span>{part}</span>
    {/each}
  </p>
  <div class="plot" bind:clientWidth={width} bind:clientHeight={height}>
    <span
      class="widest"
      aria-hidden="true"
      bind:clientWidth={gutter}
      bind:clientHeight={labels}
    >
      {#each ticks as { value, label } (value)}
        <span>{label}</span>
      {/each}
    </span>
    {#if width && gutter}
      <svg {width} {height} aria-hidden="true">
        <defs>
          <pattern
            id="{id}-break"
            width="8"
            height="8"
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)"
          >
            <line class="hatch" x1="0" x2="0" y1="0" y2="8" />
          </pattern>
        </defs>
        {#each breaks as { from, to } (from)}
          <rect
            class="break"
            x={from}
            y="0"
            width={to - from}
            {height}
            fill="url(#{id}-break)"
          />
        {/each}
        {#each ticks as { value, label } (value)}
          <line class="grid" x1={left} x2={width} y1={y(value)} y2={y(value)} />
          <text x={gutter} y={y(value)} text-anchor="end" dominant-baseline="central">
            {label}
          </text>
        {/each}
        {#if band.area}
          <path class="band" d={band.area} />
          <path class="edges" d={band.edges} />
        {/if}
        {#if found !== -1}
          <line class="chosen" x1={x(stops[at])} x2={x(stops[at])} y1="0" y2={height} />
        {/if}
        {#if graph.is === "bars"}
          <path class="bars" d={columns} />
          {#if targets}
            <path class="target behind" d={targets} />
            <path class="target" d={targets} />
          {/if}
        {:else}
          {#if graph.dots}
            <path
              class="dots"
              d={marks(graph.dots.values).join("")}
              stroke-width={days.length > 120 ? 4 : 7}
            />
          {/if}
          <polyline class="trend" points={path} />
          {#if crosses.some(Boolean)}
            <path class="cross" d={crosses.join("")} />
          {/if}
          {#if here !== null && (found !== -1 || stops.length === 1)}
            <circle class="here" cx={x(stops[at])} cy={y(here)} r="5" />
          {/if}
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
      aria-label="{title}: day on the graph"
      aria-valuetext="{showDay(days[stops[at]], now)}. {parts.join(". ")}."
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
    <span>{showDay(days[0], now)}</span>
    {#each between as n (n)}
      <span class="between" style:left="{x(n)}px">{showDay(days[n], now)}</span>
    {/each}
    {#if days.length > 1}
      <span>{showDay(days[days.length - 1], now)}</span>
    {/if}
  </p>

  <ul class="key">
    {#if graph.is === "bars"}
      <li>
        <svg width="12" height="12" aria-hidden="true">
          <path class="bars" d="M1,12V2H5V12ZM7,12V5H11V12Z" />
        </svg>
        {graph.bar}{each > 1 ? `, as the average of every ${each} days` : ""}
      </li>
      {#if targets}
        <li>
          <svg width="20" height="12" aria-hidden="true">
            <path class="target" d="M1,8H10V4H19" />
          </svg>
          {graph.targets.some((ends) => ends.length > 1)
            ? "Target, from the least to the most"
            : "Target"}
        </li>
      {/if}
    {:else}
      {#if path}
        <li>
          <svg width="20" height="12" aria-hidden="true">
            <line class="trend" x1="1" x2="19" y1="6" y2="6" />
          </svg>
          {graph.line}
        </li>
      {/if}
      {#if graph.dots}
        <li>
          <svg width="12" height="12" aria-hidden="true">
            <path class="dots" d="M6,6h0" stroke-width="7" />
          </svg>
          {graph.dots.name}
        </li>
      {/if}
      {#if graph.aside && crosses.some(Boolean)}
        <li>
          <svg width="12" height="12" aria-hidden="true">
            <path class="cross" d="M1,1l10,10m0,-10l-10,10" />
          </svg>
          {graph.aside.name}
        </li>
      {/if}
      {#if graph.ranges}
        <li>
          <svg width="20" height="12" aria-hidden="true">
            <path class="band" d="M1,1H19V11H1Z" />
            <path class="edges" d="M1,1H19M1,11H19" />
          </svg>
          {graph.ranges.name}
        </li>
      {/if}
    {/if}
    {#if breaks.length}
      <li>
        <svg width="20" height="12" aria-hidden="true">
          <rect class="break" width="20" height="12" fill="url(#{id}-break)" />
        </svg>
        Break
      </li>
    {/if}
  </ul>
</div>
