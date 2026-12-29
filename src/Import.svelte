<script lang="ts">
import { tick } from "svelte";
import BackupButton from "./BackupButton.svelte";
import { withAnswers } from "./calendar";
import { type Day, today } from "./days";
import { kindsIn } from "./describe";
import FilePicker from "./FilePicker.svelte";
import { type BreakMerge, mergeBreaks, showBreaks } from "./file-breaks";
import { named } from "./files";
import { readHistory } from "./history";
import LikelyBreaks from "./LikelyBreaks.svelte";
import { type Merge, merge } from "./merge";
import type { Model, TrendDay } from "./model";
import { showCount, showList } from "./numbers";
import {
  type Changes,
  type Rename,
  type Settings,
  type Source,
  withChanges,
} from "./records";
import type { History } from "./rows";
import SourceForm from "./SourceForm.svelte";
import { areRenamed, scalesIn } from "./scales";
import {
  giveEstimates,
  giveSide,
  giveSource,
  leaveKnown,
  leftOutOf,
  notesOn,
  showReadings,
  showSizes,
  showWhen,
} from "./sources";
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
  breaks: BreakMerge;
  facts: string[];
  /** Everything here when it was worked out. */
  over: string;
  /** Why it's asking again, if they've already answered. */
  says: string;
};
/** Something with a button for each answer. The last is to leave it out. */
type Choice = {
  is: "choosing between";
  title: string;
  text: string;
  answers: { label: string; history: History }[];
};
let step = $state.raw<
  | { is: "choosing" }
  /** isBackup is whether it's a file for the backup page. */
  | { is: "wrong"; says: string; isBackup?: boolean }
  /** Something in the file needs an answer first. */
  | Choice
  | { is: "sourcing"; history: History; says: string }
  | Asking
  | { is: "done"; says: string }
>({ is: "choosing" });
const asking = $derived(step.is === "asking" ? step : null);
const choice = $derived(step.is === "choosing between" ? step : null);
const sourcing = $derived(step.is === "sourcing" ? step : null);
let question = $state<HTMLElement>();
let done = $state<HTMLElement>();
let picker: FilePicker;

/** The first few, as there can be years of them. */
function showSome(days: Day[], most = 5): string {
  const more = days.length - most;
  const names = days.slice(0, most).map(named);
  return showList(more > 0 ? [...names, `${showCount(more, "more day")}`] : names);
}

/** What to know before answering. The trend has the file's numbers wherever they differ. */
function describe(
  history: History,
  { added, filled, different, theirs }: Merge,
  breaks: BreakMerge,
  trend: TrendDay[],
): string[] {
  const { days } = history;
  const left = trend.filter(({ left_out }) => left_out).length;
  const much = [...theirs.values()].filter(
    ({ kcal }) => kcal != null && model.unlikelyFood(kcal),
  ).length;
  return [
    days.size > 0 &&
      `It has ${showList(kindsIn(days.values()))} for ${showCount(days.size, "day")}, ${showWhen(days.keys())}.`,
    ...notesOn(history),
    added.size > 0 &&
      `${showCount(added.size, "day")} ${added.size === 1 ? "is" : "are"} new.`,
    filled.size > 0 &&
      `${showCount(filled.size, "day")} here would get ${showList(kindsIn(filled.values()))} that ${filled.size === 1 ? "it doesn't" : "they don't"} have.`,
    different.size > 0 &&
      `${showCount(different.size, "day")} here ${different.size === 1 ? "has" : "have"} different ${showList(kindsIn(different.values()))}: ${showSome([...different.keys()].sort())}. You can keep yours or use the file's.${
        added.size || filled.size || breaks.added.length
          ? " The rest is added either way."
          : ""
      }`,
    breaks.added.length > 0 &&
      `${showCount(breaks.added.length, "break")} ${breaks.added.length === 1 ? "is" : "are"} new: ${showBreaks(breaks.added)}.`,
    breaks.added.length > 0 &&
      settings.plan.kind === "supervised" &&
      "Breaks don't show or change anything while you're on a medically supervised diet. They're kept in case you need them again.",
    ...breaks.leftOut,
    left &&
      `The trend would leave out ${showCount(left, "weigh-in")} as too far from the rest. ${left === 1 ? "It may be a typo" : "They may be typos"}.`,
    much &&
      `${showCount(much, "day")} in it ${much === 1 ? "has" : "have"} so many calories that there may be an extra digit.`,
  ].filter((fact) => typeof fact === "string");
}

function ask(history: History, says = ""): typeof step {
  const changes = merge(saved.days, history.days);
  const breaks = mergeBreaks(saved.calendar, history.breaks);
  if (!changes.theirs.size && !breaks.added.length) {
    let known = "Everything in this file is already here.";
    if (leftOutOf(history).length || breaks.leftOut.length) {
      known =
        history.days.size || breaks.hasKnown
          ? "Everything else in this file is already here."
          : "There's nothing else in it to add.";
    }
    return {
      is: "done",
      says: [...notesOn(history), ...breaks.leftOut, known, "Nothing changed."].join(
        " ",
      ),
    };
  }
  const tryWith = (some: Changes) =>
    tryTrend(
      model,
      {
        ...saved,
        settings,
        days: withChanges(saved.days, some),
        calendar: withAnswers(saved.calendar, breaks.added, [], today()),
      },
      today(),
    );
  const trend = tryWith(changes.theirs);
  if (!trend || (changes.different.size && !tryWith(changes.mine))) {
    return { is: "wrong", says: "The calculations can't use what's in it." };
  }
  const facts = describe(history, changes, breaks, trend);
  return { is: "asking", history, changes, breaks, facts, over: asText(saved), says };
}

/** The next thing to ask about a file, until there's nothing left but adding it. */
function next(history: History): typeof step {
  const { estimates, unsided, unsourced } = history;
  if (estimates.size) {
    return {
      is: "choosing between",
      title: "Add your body fat estimates?",
      text: `It has ${showReadings(estimates, "body fat estimate")}, that you made by eye in MacroFactor. These can change your protein, fat and carbs, and your goals.`,
      answers: [
        { label: "Add them", history: giveEstimates(history, true) },
        { label: "Leave them out", history: giveEstimates(history, false) },
      ],
    };
  }
  if (unsided.length) {
    return {
      is: "choosing between",
      title: "Which side were these?",
      text: `It has ${showSizes(unsided)}. The file doesn't say which side they're of, and this app keeps left and right apart.`,
      answers: [
        { label: "Left", history: giveSide(history, "left") },
        { label: "Right", history: giveSide(history, "right") },
        { label: "Leave them out", history: giveSide(history, null) },
      ],
    };
  }
  if (!unsourced.size) return ask(history);
  start ??= { history, renamed: saved.renamed_scales };
  return { is: "sourcing", history, says: "" };
}

/** The file before they've said where any body fat is from, and what they'd renamed. */
let start: { history: History; renamed: readonly Rename[] } | null = null;
/** Starts those questions again if another tab has renamed a scale they may have named. */
function sourceAgain(): typeof step | null {
  if (!start || !areRenamed(start.renamed, saved.renamed_scales)) return null;
  start.renamed = saved.renamed_scales;
  const says =
    "A scale has a new name since you chose this file. Where did this body fat come from?";
  return { is: "sourcing", history: start.history, says };
}

const lastScale = $derived(scalesIn(saved.days, saved.renamed_scales)[0] ?? "");

async function answerSource(history: History, source: Source | null, until: Day) {
  const again = sourceAgain();
  if (again) {
    await go(again);
    return "";
  }
  const given = giveSource(history, source, until);
  if ("clash" in given) {
    const instead =
      source?.method === "scale" ? "Give this one another name" : "Choose another";
    return `The file has another from there on ${named(given.clash)}. ${instead}, or leave it out.`;
  }
  await go(next(given.history));
  return "";
}

async function choose(file: File) {
  step = { is: "choosing" };
  start = null;
  await onchanged();
  const read = await readHistory(file);
  await go(
    "problem" in read
      ? { is: "wrong", says: read.problem, isBackup: read.page === "backup" }
      : next(leaveKnown(read.found, saved.days)),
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
    const again = sourceAgain();
    if (again) return again;
    return ask(
      asked.history,
      "What's here has changed since you chose this file. Check these numbers, then choose again.",
    );
  }
  const { added, filled, different, mine, theirs } = asked.changes;
  const changes = useTheirs ? theirs : mine;
  const { added: breaks, leftOut } = asked.breaks;
  try {
    await saveDays(
      changes,
      saved.renamed_scales,
      breaks.length
        ? (calendar) => withAnswers(calendar, breaks, [], today())
        : undefined,
    );
  } catch {
    return { ...asked, says: "This couldn't be saved, so nothing has changed." };
  }
  await onchanged();
  const what = showList(
    [
      added.size > 0 && `added ${showCount(added.size, "day")}`,
      filled.size > 0 && `filled in ${showCount(filled.size, "day")}`,
      different.size > 0 &&
        `${useTheirs ? "used the file's numbers" : "kept yours"} for ${showCount(different.size, "day")}`,
    ].filter((part) => typeof part === "string"),
  );
  const says = [
    what && `${what[0].toUpperCase()}${what.slice(1)}.`,
    breaks.length > 0 &&
      `Added your ${breaks.length === 1 ? "break" : "breaks"} from ${showBreaks(breaks)}.`,
    ...leftOut,
    !changes.size && !breaks.length && "Nothing changed.",
  ];
  return { is: "done", says: says.filter(Boolean).join(" ") };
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
  <div>
    <h2 id="{id}-import">Import a file</h2>
    <p>
      <strong>From MacroFactor:</strong> go to More, Data Management, Data Export, then
      Granular Export, and choose the file it makes. It takes your weight, calories,
      macros, fibre, body fat and measurements, but not MacroFactor's trend or
      expenditure.
    </p>
    <p>
      <strong>From Cronometer:</strong> on its website, go to Settings, Account, Account
      Data, then Export Data. Use Export Daily Nutrition for your calories, macros and
      fibre, and Export Biometrics for your weight, body fat and sizes. Import both
      files, one at a time and in any order.
    </p>
    <p>
      <strong>From trendline's terminal app:</strong> run
      <code>trendline export history.csv</code>, then choose that file. One made from
      <a href="https://github.com/damwaingames/trendline-tui#csv-template"
        >its CSV template</a
      >
      works too. Both can have breaks as well as what you've logged.
    </p>
    <p>
      This never deletes anything, and doesn't change your settings or the targets
      you've accepted. If you imported a file before version 0.7.0, only its weights and
      calories were kept. Import it again to add the rest.
    </p>
  </div>
  <div>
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
    {#if choice || sourcing || asking}
      {#key step}
        <section
          class="question"
          aria-labelledby="{id}-question"
          tabindex="-1"
          bind:this={question}
        >
          {#if choice}
            <div id="{id}-question">
              <p><strong>{choice.title}</strong></p>
              <p>{choice.text}</p>
            </div>
            <div class="buttons">
              {#each choice.answers as { label, history }, n (label)}
                <button
                  type="button"
                  class={{ quiet: n === choice.answers.length - 1 }}
                  onclick={() => go(next(history))}
                >
                  {label}
                </button>
              {/each}
              <button type="button" class="quiet" onclick={cancel}>Cancel</button>
            </div>
          {:else if sourcing}
            <div id="{id}-question">
              <p>
                <strong>{sourcing.says || "Where did this body fat come from?"}</strong>
              </p>
              <p>
                The file has {showReadings(sourcing.history.unsourced)}, and doesn't say
                where they came from. It matters, as a DEXA, a scale and an estimate can
                be a long way apart.
              </p>
            </div>
            <SourceForm
              readings={sourcing.history.unsourced}
              device={lastScale}
              onanswer={(source, until) =>
                answerSource(sourcing.history, source, until)}
              oncancel={cancel}
            />
          {:else if asking}
            <div id="{id}-question">
              <p><strong>{asking.says || "Import this file?"}</strong></p>
              {#each asking.facts as fact (fact)}
                <p>{fact}</p>
              {/each}
            </div>
            <div class="buttons">
              <button type="button" onclick={() => answer(false)}>
                {asking.changes.different.size ? "Keep mine" : "Import"}
              </button>
              {#if asking.changes.different.size}
                <button type="button" class="quiet" onclick={() => answer(true)}>
                  Use the file's
                </button>
              {/if}
              <button type="button" class="quiet" onclick={cancel}>Cancel</button>
            </div>
            <BackupButton label="Back up what's here now" quiet {onchanged} />
          {/if}
        </section>
      {/key}
    {:else if step.is === "done"}
      <p tabindex="-1" class="done" bind:this={done}>
        {step.says}
        <a href="#home">See your entries</a>
        or <a href="#past">what trendline would have said</a>.
      </p>
      <LikelyBreaks records={{ ...saved, settings }} {model} on_import {onchanged} />
    {/if}
  </div>
</section>
