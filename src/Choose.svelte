<script lang="ts">
import { tick } from "svelte";
import { GROUPS } from "./charts";
import { EXTRAS, isOurs, nameOf, withItem, withMoved, withoutItem } from "./home";
import type { Chosen, HomeItem } from "./records";
import { whyNotSaved } from "./saving";
import { saveHome } from "./storage";

type Props = { home: Chosen; supervised: boolean; onchanged: () => Promise<void> };
let { home, supervised, onchanged }: Props = $props();
const id = $props.id();

const groups = $derived(
  [...GROUPS, { label: "In words", names: EXTRAS as readonly HomeItem[] }]
    .map(({ label, names }) => ({
      label,
      names: names.filter(
        (name) => !home.includes(name) && !(supervised && isOurs(name)),
      ),
    }))
    .filter(({ names }) => names.length),
);
const first = $derived(groups[0]?.names[0]);
let picked = $state<HomeItem>();
const adding = $derived(
  groups.some(({ names }) => names.some((name) => name === picked)) ? picked : first,
);

let status = $state("");
let list: HTMLElement;
let heading: HTMLElement;
let last = Promise.resolve();

/** Each waits for the one before, so none of what they press is lost. */
function save(change: (home: Chosen) => Chosen, says: () => string): Promise<void> {
  const turn = last.then(() => saveNow(change, says));
  last = turn.catch(() => undefined);
  return turn;
}

async function saveNow(change: (home: Chosen) => Chosen, says: () => string) {
  status = "";
  try {
    await saveHome(change);
    await onchanged();
    status = says();
  } catch (error) {
    status = await whyNotSaved(error, "Try again.", onchanged);
  }
  await tick();
}

/** Holding Enter down presses a button again and again, each time on the next thing. */
function once(event: KeyboardEvent) {
  if (event.repeat) event.preventDefault();
}

const placeOf = (item: HomeItem) => `${home.indexOf(item) + 1} of ${home.length}`;

async function add(item: HomeItem) {
  await save(
    (home) => withItem(home, item),
    () => `Added ${nameOf(item)}. It's ${placeOf(item)}.`,
  );
  // The button they pressed has gone if that was the last one.
  if (!first) heading.focus();
}

async function move(item: HomeItem, by: -1 | 1) {
  await save(
    (home) => withMoved(home, item, by),
    () => `Moved ${nameOf(item)} ${by < 0 ? "up" : "down"}. It's ${placeOf(item)}.`,
  );
  // Moving it takes the focus away, and there's no more up at the top.
  const [up, down] = buttonsFor(item);
  (by < 0 ? [up, down] : [down, up])
    .find((button) => button && !button.disabled)
    ?.focus();
}

async function remove(item: HomeItem) {
  const place = home.indexOf(item);
  await save(
    (home) => withoutItem(home, item),
    () => `Removed ${nameOf(item)}.`,
  );
  if (home.includes(item)) return;
  const next = home[Math.min(place, home.length - 1)];
  buttonsFor(next)[2].focus();
}

const buttonsFor = (item: HomeItem) => [
  ...(list.children[home.indexOf(item)]?.querySelectorAll("button") ?? []),
];
</script>

<section class="card">
  <h2 id="{id}-chosen" tabindex="-1" bind:this={heading}>On the main screen</h2>
  <p>
    The first one is at the top, with a large number. The rest are at the bottom, so
    your target stays easy to find.
  </p>
  <ol class="chosen" aria-labelledby="{id}-chosen" bind:this={list}>
    {#each home as item, n (item)}
      <li>
        <span>{nameOf(item)}</span>
        <div class="buttons">
          <button
            type="button"
            class="quiet"
            aria-label="Move {nameOf(item)} up"
            disabled={n === 0}
            onclick={() => move(item, -1)}
          >
            Up
          </button>
          <button
            type="button"
            class="quiet"
            aria-label="Move {nameOf(item)} down"
            disabled={n === home.length - 1}
            onclick={() => move(item, 1)}
          >
            Down
          </button>
          <button
            type="button"
            class="quiet"
            aria-label="Remove {nameOf(item)}"
            onkeydown={once}
            onclick={() => remove(item)}
          >
            Remove
          </button>
        </div>
      </li>
    {/each}
  </ol>
  <p class="status" role="status">{status}</p>
  {#if adding}
    <div class="find">
      <div class="field">
        <label for="{id}-add">Something to add</label>
        <div class="box">
          <select id="{id}-add" bind:value={() => adding, (item) => (picked = item)}>
            {#each groups as { label, names } (label)}
              <optgroup {label}>
                {#each names as name (name)}
                  <option value={name}>{nameOf(name)}</option>
                {/each}
              </optgroup>
            {/each}
          </select>
        </div>
      </div>
      <!-- A double click would add the next thing too, as that's picked by then. -->
      <button
        type="button"
        onkeydown={once}
        onclick={({ detail }) => detail < 2 && add(adding)}
      >
        Add
      </button>
    </div>
  {/if}
</section>

<p>These save as you change them, and they're in your backups.</p>
