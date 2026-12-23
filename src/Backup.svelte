<script lang="ts">
import { tick } from "svelte";
import BackupButton from "./BackupButton.svelte";
import { type Backup, readBackup } from "./backup";
import { hold } from "./busy";
import { showDay, today } from "./days";
import Install from "./Install.svelte";
import { isPhoneOrPad, wayToInstall } from "./install.svelte";
import type { Model } from "./model";
import type { Records } from "./records";
import { askToKeep, replaceAll, type Saved } from "./storage";
import { findTargets } from "./targets";

type Props = {
  saved: Saved;
  model: Model;
  /** Resolves once `saved` is up to date. */
  onchanged: () => Promise<void>;
};
let { saved, model, onchanged }: Props = $props();
const id = $props.id();

let chosen = $state.raw<{ backup: Backup; over: string }>();
let problem = $state("");
let status = $state("");
let restored = $state("");
let question = $state<HTMLElement>();
let done = $state<HTMLElement>();
let picker = $state<HTMLInputElement>();

const count = (many: number, what: string) => `${many} ${what}${many === 1 ? "" : "s"}`;
const contents = ({ days, weeks }: Pick<Records, "days" | "weeks">) =>
  `${count(days.size, "day")}${weeks.length ? ` and ${count(weeks.length, "weekly target")}` : ""}`;

/** Everything here now, to notice if another tab changes it. */
const here = () => JSON.stringify([saved.settings, [...saved.days], saved.weeks]);
const missing = $derived(
  [...saved.days.keys()].filter((day) => !chosen?.backup.records.days.has(day)).length,
);

const way = $derived(wayToInstall());

// Choosing a file puts the page out of sight on a phone, which isn't a time to reload.
let choosing = $state(false);
$effect(() => (choosing ? hold() : undefined));

async function choose() {
  const file = picker?.files?.[0];
  if (!file) return;
  chosen = undefined;
  problem = status = restored = "";
  await onchanged();
  const read = await readBackup(file);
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

async function restore() {
  if (!chosen) return;
  status = await tryToRestore(chosen);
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
  restored = `Restored ${contents(records)} from the backup made on ${showDay(made, today())}.`;
  return "";
}

async function cancel() {
  chosen = undefined;
  status = "";
  await tick();
  picker?.focus();
}
</script>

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
    <BackupButton label="Save a backup" {onchanged} />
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
        choosing = true;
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
  {#if chosen}
    <section
      class="question"
      aria-labelledby="{id}-question"
      tabindex="-1"
      bind:this={question}
    >
      <div id="{id}-question">
        <p>
          <strong
            >Restore the backup from {showDay(chosen.backup.made, today())}?</strong
          >
          It has {contents(chosen.backup.records)}.
        </p>
        {#if saved.settings}
          <p>
            This replaces everything here: your settings and
            {contents(saved)}.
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
        <button type="button" class="quiet" onclick={cancel}>Cancel</button>
      </div>
      {#if saved.settings}
        <BackupButton label="Back up what's here now" quiet {onchanged} />
      {/if}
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
