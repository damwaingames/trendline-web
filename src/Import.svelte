<script lang="ts">
import { tick } from "svelte";
import BackupButton from "./BackupButton.svelte";
import { readCsv } from "./csv";
import { dayOf, today } from "./days";
import FilePicker from "./FilePicker.svelte";
import { isZip, named, readFile } from "./files";
import { readMacroFactor } from "./macrofactor";
import { type Merge, merge } from "./merge";
import type { Model, TrendDay } from "./model";
import { showCount } from "./numbers";
import { type Changes, type Settings, withChanges } from "./records";
import type { History } from "./rows";
import { asText, type Saved, saveDays } from "./storage";
import { tryTrend } from "./targets";

type Props = {
  saved: Saved;
  settings: Settings;
  model: Model;
  /** Resolves once `saved` is up to date. */
  onchanged: () => Promise<void>;
};
let { saved, settings, model, onchanged }: Props = $props();
const id = $props.id();

type Asking = {
  is: "asking";
  history: History;
  changes: Merge;
  facts: string[];
  /** Everything here when it was worked out. */
  over: string;
  /** Why it's asking again, if they've already answered. */
  says: string;
};
let step = $state.raw<
  | { is: "choosing" }
  /** isBackup is whether it's a file for the backup page. */
  | { is: "wrong"; says: string; isBackup?: boolean }
  | Asking
  | { is: "done"; says: string }
>({ is: "choosing" });
const asking = $derived(step.is === "asking" ? step : null);
let question = $state<HTMLElement>();
let done = $state<HTMLElement>();
let picker: FilePicker;

const list = (items: string[]) => new Intl.ListFormat("en-GB").format(items);

/** What to know before answering. The trend has the file's numbers wherever they differ. */
function describe(
  { days, others, leftOut }: History,
  { added, filled, differ, theirs }: Merge,
  trend: TrendDay[],
): string[] {
  const dates = [...days.keys()].sort();
  const left = trend.filter(({ left_out }) => left_out).length;
  const much = [...theirs.values()].filter(
    ({ kcal }) => kcal != null && model.unlikelyFood(kcal),
  ).length;
  const [first, last] = [dates[0], dates[dates.length - 1]];
  return [
    `It has weights or calories for ${showCount(days.size, "day")}, ${
      first === last ? named(first) : `from ${named(first)} to ${named(last)}`
    }.`,
    ...leftOut,
    added && `${showCount(added, "day")} ${added === 1 ? "is" : "are"} new.`,
    filled &&
      `${showCount(filled, "day")} here would get a weight or calories that ${filled === 1 ? "it doesn't" : "they don't"} have.`,
    differ &&
      `${showCount(differ, "day")} ${differ === 1 ? "has" : "have"} a different weight or calories here. You can keep yours or use the file's.${
        added || filled ? " The rest is added either way." : ""
      }`,
    left &&
      `The trend would leave out ${showCount(left, "weigh-in")} as too far from the rest. ${left === 1 ? "It may be a typo" : "They may be typos"}.`,
    much &&
      `${showCount(much, "day")} in it ${much === 1 ? "has" : "have"} so many calories that there may be an extra digit.`,
    others.length > 0 && `It also has ${list(others)}, which this app doesn't keep.`,
  ].filter((fact) => typeof fact === "string");
}

function ask(history: History, says = ""): typeof step {
  const changes = merge(saved.days, history.days);
  if (!changes.theirs.size) {
    const { leftOut } = history;
    const all = leftOut.length ? "Everything else" : "Everything";
    return {
      is: "done",
      says: [...leftOut, `${all} in this file is already here. Nothing changed.`].join(
        " ",
      ),
    };
  }
  const tryWith = (some: Changes) =>
    tryTrend(
      model,
      { settings, days: withChanges(saved.days, some), weeks: saved.weeks },
      today(),
    );
  const trend = tryWith(changes.theirs);
  if (!trend || (changes.differ && !tryWith(changes.mine))) {
    return { is: "wrong", says: "The calculations can't use what's in it." };
  }
  const facts = describe(history, changes, trend);
  return { is: "asking", history, changes, facts, over: asText(saved), says };
}

async function choose(file: File) {
  step = { is: "choosing" };
  await onchanged();
  const read = await readFile(file, "import", (text, bytes) =>
    isZip(text)
      ? readMacroFactor(bytes, file.name, today())
      : readCsv(text, dayOf(new Date(file.lastModified)), today()),
  );
  await go(
    "problem" in read
      ? { is: "wrong", says: read.problem, isBackup: read.page === "backup" }
      : ask(read.found),
  );
}

/** Moves to whatever there is to read next. */
async function go(next: typeof step) {
  step = next;
  await tick();
  (question ?? done)?.focus();
}

async function save(asked: Asking, useTheirs: boolean): Promise<typeof step> {
  await onchanged();
  if (asText(saved) !== asked.over) {
    return ask(
      asked.history,
      "What's here has changed since you chose this file. Check these numbers, then choose again.",
    );
  }
  const { added, filled, differ, mine, theirs } = asked.changes;
  const changes = useTheirs ? theirs : mine;
  try {
    await saveDays(changes);
  } catch {
    return { ...asked, says: "This couldn't be saved, so nothing has changed." };
  }
  await onchanged();
  const what = list(
    [
      added && `added ${showCount(added, "day")}`,
      filled && `filled in ${showCount(filled, "day")}`,
      differ &&
        `${useTheirs ? "used the file's numbers" : "kept yours"} for ${showCount(differ, "day")}`,
    ].filter((part) => typeof part === "string"),
  );
  const says = `${what[0].toUpperCase()}${what.slice(1)}.`;
  return { is: "done", says: changes.size ? says : `${says} Nothing changed.` };
}

let saving = false;
async function answer(useTheirs: boolean) {
  // The second of two quick presses would ask again, as the first has changed what's here.
  if (!asking || saving) return;
  saving = true;
  await go(await save(asking, useTheirs));
  saving = false;
}

async function cancel() {
  await go({ is: "choosing" });
  picker.focus();
}
</script>

<section class="card" aria-labelledby="{id}-import">
  <h2 id="{id}-import">Weights and calories</h2>
  <p>
    <strong>From MacroFactor:</strong> go to More, Data Management, Data Export, then
    Granular Export, and choose the file it makes. Only your scale weights and calories
    are used, not MacroFactor's trend or expenditure.
  </p>
  <p>
    <strong>From Cronometer:</strong> on its website, go to Settings, Account, Account
    Data, then Export Data. Use Export Daily Nutrition for your calories, and Export
    Biometrics for your weights. Import both files, one at a time and in any order. Only
    your calories and weights are used.
  </p>
  <p>
    <strong>From trendline's terminal app:</strong> run
    <code>trendline export history.csv</code>, then choose that file. One made from
    <a href="https://github.com/damwaingames/trendline-tui#csv-template"
      >its CSV template</a
    >
    works too.
  </p>
  <p>
    This adds weights and calories. It never deletes anything, and doesn't change your
    settings or the targets you've accepted.
  </p>
  <FilePicker
    bind:this={picker}
    label="File to import"
    problem={step.is === "wrong"
      ? `This file can't be imported, so nothing has changed. ${step.says}`
      : ""}
    onchoose={choose}
  >
    {#snippet elsewhere()}
      {#if step.is === "wrong" && step.isBackup}
        <a href="#backup">Choose it on the backup page instead</a>.
      {/if}
    {/snippet}
  </FilePicker>
  {#if asking}
    <section
      class="question"
      aria-labelledby="{id}-question"
      tabindex="-1"
      bind:this={question}
    >
      <div id="{id}-question">
        <p><strong>{asking.says || "Import this file?"}</strong></p>
        {#each asking.facts as fact (fact)}
          <p>{fact}</p>
        {/each}
      </div>
      <div class="buttons">
        <button type="button" onclick={() => answer(false)}>
          {asking.changes.differ ? "Keep mine" : "Import"}
        </button>
        {#if asking.changes.differ}
          <button type="button" class="quiet" onclick={() => answer(true)}>
            Use the file's
          </button>
        {/if}
        <button type="button" class="quiet" onclick={cancel}>Cancel</button>
      </div>
      <BackupButton label="Back up what's here now" quiet {onchanged} />
    </section>
  {:else if step.is === "done"}
    <p tabindex="-1" class="done" bind:this={done}>
      {step.says}
      <a href="#home">See your entries</a>
    </p>
  {/if}
</section>
