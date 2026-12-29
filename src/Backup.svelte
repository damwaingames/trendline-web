<script lang="ts">
import { tick } from "svelte";
import BackupButton from "./BackupButton.svelte";
import { type Backup, readBackup } from "./backup";
import { showDay, today } from "./days";
import Export from "./Export.svelte";
import FilePicker from "./FilePicker.svelte";
import Install from "./Install.svelte";
import { isPhoneOrPad, wayToInstall } from "./install.svelte";
import type { Model } from "./model";
import { showCount, showList } from "./numbers";
import type { Records } from "./records";
import { askToKeep, asText, replaceAll, type Saved } from "./storage";
import { tryTrend } from "./targets";

type Props = {
  saved: Saved;
  model: Model;
  /** Resolves once `saved` is up to date. */
  onchanged: () => Promise<void>;
  onrestored: () => void;
};
let { saved, model, onchanged, onrestored }: Props = $props();
const id = $props.id();

let chosen = $state.raw<{ backup: Backup; over: string }>();
let problem = $state("");
/** Whether it's a file for the import page. */
let isForImport = $state(false);
let status = $state("");
let restored = $state("");
let question = $state<HTMLElement>();
let done = $state<HTMLElement>();
let picker: FilePicker;
let csv = $state<Export>();

function contents({ days, weeks, calendar }: Omit<Records, "settings">): string {
  const counts = [
    { many: weeks.length, what: "weekly target" },
    { many: calendar.day_types.length, what: "day type" },
    { many: calendar.breaks.length, what: "break" },
  ].filter(({ many }) => many);
  return showList([
    showCount(days.size, "day"),
    ...counts.map(({ many, what }) => showCount(many, what)),
  ]);
}

const missing = $derived(
  [...saved.days.keys()].filter((day) => !chosen?.backup.records.days.has(day)).length,
);

const way = $derived(wayToInstall());

async function choose(file: File) {
  chosen = undefined;
  problem = status = restored = "";
  isForImport = false;
  await onchanged();
  const read = await readBackup(file);
  if ("problem" in read) {
    problem = read.problem;
    isForImport = read.page === "import";
    return;
  }
  // It can pass every check and still be something the calculations refuse.
  if (!tryTrend(model, read.found.records, today())) {
    problem = "The calculations can't use what's in it.";
    return;
  }
  chosen = { backup: read.found, over: asText(saved) };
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
  if (asText(saved) !== over) {
    chosen = { backup, over: asText(saved) };
    return "What's here has changed since you chose this file. Check the numbers above, then restore it.";
  }
  const { made, records } = backup;
  try {
    await replaceAll(records, made);
  } catch {
    return "This couldn't be restored, so nothing has changed.";
  }
  onrestored();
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
  picker.focus();
}
</script>

{#if saved.settings}
  <section class="card" aria-labelledby="{id}-save">
    <h2 id="{id}-save">Save a backup</h2>
    <p>
      It's one file with your settings, day types and breaks, every day you've logged
      and every weekly target you've accepted.
    </p>
    <p>
      <strong>It isn't encrypted.</strong> Anyone who can open the file can see your
      weights, body fat and measurements, and what you've eaten.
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
  <FilePicker
    bind:this={picker}
    label="Backup file"
    problem={problem &&
      `This file can't be restored, so nothing has changed. ${problem}`}
    onchoose={choose}
  >
    {#snippet elsewhere()}
      {#if isForImport && saved.settings}
        <a href="#import">Choose it on the import page instead</a>.
      {:else if isForImport}
        Once you've set up, you can import it.
      {/if}
    {/snippet}
  </FilePicker>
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
  <Export bind:this={csv} hasBreaks={saved.calendar.breaks.length > 0} />
  {#if way}
    <Install {way} ongone={() => csv?.focus()} />
  {/if}
{/if}
