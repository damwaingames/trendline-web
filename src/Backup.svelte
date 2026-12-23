<script lang="ts">
import { onMount, tick } from "svelte";
import { type Backup, makeBackup, readBackup } from "./backup";
import { hold } from "./busy";
import { showDay, today } from "./days";
import Install from "./Install.svelte";
import { isPhoneOrPad, wayToInstall } from "./install.svelte";
import type { Model } from "./model";
import { askToKeep, readAll, replaceAll, type Saved, saveLastBackup } from "./storage";
import { findTargets } from "./targets";

type Props = {
  saved: Saved;
  model: Model;
  /** Resolves once `saved` is up to date. */
  onchanged: () => Promise<void>;
};
let { saved, model, onchanged }: Props = $props();
const id = $props.id();

let making = $state("");
let makingFirst = $state("");
let unshared = $state(false);
let chosen = $state.raw<{ backup: Backup; over: string }>();
let problem = $state("");
let status = $state("");
let restored = $state("");
let question = $state<HTMLElement>();
let done = $state<HTMLElement>();
let picker = $state<HTMLInputElement>();

const count = (many: number, what: string) => `${many} ${what}${many === 1 ? "" : "s"}`;
const contents = (days: number, weeks: number) =>
  `${count(days, "day")}${weeks ? ` and ${count(weeks, "weekly target")}` : ""}`;

/** Everything here now, to notice if another tab changes it. */
const here = () => JSON.stringify([saved.settings, [...saved.days], saved.weeks]);
const missing = $derived(
  [...saved.days.keys()].filter((day) => !chosen?.backup.records.days.has(day)).length,
);

const found = $derived(
  chosen && {
    made: chosen.backup.made,
    days: chosen.backup.records.days.size,
    weeks: chosen.backup.records.weeks.length,
  },
);
const way = $derived(wayToInstall());

// Choosing a file puts the page out of sight on a phone, which isn't a time to reload.
let release: (() => void) | undefined;
const keepOpen = () => {
  release ??= hold();
};
onMount(() => () => release?.());

function download(file: File) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = file.name;
  link.click();
  // The browser may not have read it all yet.
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

/**
 * Gives the browser a file, and says how that went. On an iPhone or iPad, an installed
 * app can get stuck on a download, so it goes to the share sheet.
 */
async function backUp(share: boolean): Promise<string> {
  const done = hold();
  unshared = false;
  try {
    const made = today();
    const { settings, days, weeks } = await readAll();
    if (!settings) return "There's nothing to back up yet.";
    const file = makeBackup({ settings, days, weeks }, made);
    const sharing = share && navigator.canShare?.({ files: [file] });
    if (sharing) {
      try {
        await navigator.share({ files: [file] });
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") {
          return "The share sheet was closed, so no backup was made.";
        }
        unshared = true;
        return "This couldn't be shared.";
      }
    } else download(file);
    await saveLastBackup(made);
    await onchanged();
    return sharing
      ? "Backup made. Check that it's where you saved it."
      : "The backup has gone to your browser's downloads. Check that it's there.";
  } catch {
    return "Something went wrong, so this may not have been backed up.";
  } finally {
    done();
  }
}

async function choose() {
  const file = picker?.files?.[0];
  if (!file) return;
  chosen = undefined;
  problem = status = restored = "";
  await onchanged();
  const read = await readBackup(file, today());
  if ("problem" in read) {
    problem = read.problem;
    return;
  }
  const { settings, days, weeks } = read.backup.records;
  try {
    // A file can pass every check and still be something the calculations refuse.
    const trend = model.trend(days, settings.guess_kcal);
    findTargets(model, settings, days, weeks, trend, today());
  } catch {
    problem = "The calculations can't use what's in it.";
    return;
  }
  chosen = { backup: read.backup, over: here() };
  await tick();
  question?.focus();
}

let restoring = false;
async function restore() {
  if (!chosen || restoring) return;
  restoring = true;
  status = await tryToRestore(chosen).finally(() => {
    restoring = false;
  });
  await tick();
  done?.focus();
}

async function tryToRestore({ backup, over }: NonNullable<typeof chosen>) {
  await onchanged();
  if (here() !== over) {
    chosen = { backup, over: here() };
    return "What's here has changed since you chose this file. Check the numbers above, then restore it.";
  }
  const { made, records } = backup;
  try {
    await replaceAll(records, made);
  } catch {
    return "This couldn't be restored, so nothing has changed.";
  }
  await onchanged();
  askToKeep();
  chosen = undefined;
  restored = `Restored ${contents(records.days.size, records.weeks.length)} from the backup made on ${showDay(made, today())}.`;
  return "";
}

async function cancel() {
  chosen = undefined;
  makingFirst = status = "";
  await tick();
  picker?.focus();
}
</script>

{#snippet instead(say: (said: string) => void)}
  {#if unshared}
    <button type="button" class="quiet" onclick={async () => say(await backUp(false))}>
      Download it instead
    </button>
  {/if}
{/snippet}

{#if saved.settings}
  <section class="card" aria-labelledby="{id}-save">
    <h2 id="{id}-save">Save a backup</h2>
    <p>
      It's one file with your settings, every day you've logged and every weekly target
      you've accepted.
    </p>
    <p>
      <strong>It isn't encrypted.</strong> Anyone who can open the file can see your
      weights and what you've eaten.
    </p>
    {#if isPhoneOrPad}
      <p>When the share sheet opens, choose <strong>Save to Files</strong>.</p>
    {/if}
    <div class="buttons">
      <button
        type="button"
        onclick={async () => {
          making = await backUp(isPhoneOrPad);
        }}
      >
        Save a backup
      </button>
      {@render instead((said) => {
        making = said;
      })}
    </div>
    <p class="status" role="status">{making}</p>
    <p class="hint">
      {saved.last_backup
        ? `Last backup: ${showDay(saved.last_backup, today())}.`
        : "No backup yet."}
      The app can't see where the file went, or whether you still have it.
    </p>
  </section>
{/if}

<section class="card" aria-labelledby="{id}-restore">
  <h2 id="{id}-restore">Restore a backup</h2>
  <p>This puts back everything in a backup file. It asks before it changes anything.</p>
  <div class="field">
    <label for="{id}-file">Backup file</label>
    <input
      id="{id}-file"
      type="file"
      bind:this={picker}
      onclick={() => {
        keepOpen();
        // So that choosing the same file again still counts.
        if (picker) picker.value = "";
      }}
      onchange={choose}
      aria-describedby="{id}-problem"
    >
    <div id="{id}-problem" role="alert">
      {#if problem}
        <p class="problem">
          This file can't be restored, so nothing has changed. {problem}
        </p>
      {/if}
    </div>
  </div>
  {#if found}
    <section
      class="question"
      aria-labelledby="{id}-question"
      tabindex="-1"
      bind:this={question}
    >
      <div id="{id}-question">
        <p>
          <strong>Restore the backup from {showDay(found.made, today())}?</strong>
          It has {contents(found.days, found.weeks)}.
        </p>
        {#if saved.settings}
          <p>
            This replaces everything here: your settings and
            {contents(saved.days.size, saved.weeks.length)}.
            {#if missing}
              {missing === 1
                ? "1 day here isn't in the backup, so it would go."
                : `${missing} days here aren't in the backup, so they would go.`}
            {/if}
          </p>
        {/if}
      </div>
      <div class="buttons">
        <button type="button" onclick={restore}>
          {saved.settings ? "Replace everything" : "Restore"}
        </button>
        {#if saved.settings}
          <button
            type="button"
            class="quiet"
            onclick={async () => {
              makingFirst = await backUp(isPhoneOrPad);
            }}
          >
            Back up what's here now
          </button>
        {/if}
        {@render instead((said) => {
          makingFirst = said;
        })}
        <button type="button" class="quiet" onclick={cancel}>Cancel</button>
      </div>
      <p class="status" role="status">{makingFirst}</p>
    </section>
  {/if}
  <p class="status" role="status">{status}</p>
  {#if restored}
    <p tabindex="-1" class="done" bind:this={done}>
      {restored}
      <a href="#home">See your entries</a>
    </p>
  {/if}
</section>

{#if saved.settings}
  {#if way}
    <Install {way} />
  {/if}
{/if}
