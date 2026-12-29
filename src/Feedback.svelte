<script lang="ts">
import { tick } from "svelte";
import { hold } from "./busy";
import { feedback } from "./feedback";
import type { Model } from "./model";
import type { Days } from "./records";
import SaveButton from "./SaveButton.svelte";

let { days, model }: { days: Days; model: Model } = $props();
const id = $props.id();

let text = $state("");
let status = $state("");
let working = false;
let result = $state<HTMLElement>();
$effect(() => (text ? hold() : undefined));

async function make() {
  if (working) return;
  working = true;
  text = "";
  status = "Working it out…";
  const made = await feedback(model, days, __VERSION__);
  working = false;
  status = "problem" in made ? made.problem : "";
  if ("problem" in made) return;
  text = made.file;
  await tick();
  result?.focus();
}

async function toSave() {
  return new File([text], "trendline-feedback.toml", { type: "application/toml" });
}
</script>

<section class="card" aria-labelledby="{id}-about">
  <h2 id="{id}-about">How well trendline predicts your weight</h2>
  <p>
    This makes a short text file with scores for how well trendline predicted your next
    weigh-in, and your weight 4 weeks ahead. It has them for the settings the
    calculations use now, and with some of them a bit lower or higher. Scores from many
    people could show which settings to change.
  </p>
  <p>
    <strong>It isn't sent anywhere.</strong> It's made on this device, and only saved if
    you choose to. There's nowhere to send it yet.
  </p>
  <p>
    It needs about four months of weighing in at least twice a week and logging food on
    at least half of days.
  </p>
</section>
<section class="card" aria-labelledby="{id}-inside">
  <h2 id="{id}-inside">What's in it</h2>
  <p>
    It doesn't have your weights, calories, TDEE, dates, body fat or measurements in it.
    It does say roughly how many weeks you've logged, and how many days a week you
    usually weigh in and log food.
  </p>
  <p>
    From the scores, someone who knows how trendline works could also make a rough guess
    at whether you eat more on days you don't log. If your weight varies more from day
    to day than most people's, they could maybe guess at what you weigh too.
  </p>
  <p>
    Two files from the same person can be matched, so it's best not to post yours
    anywhere with your name on it.
  </p>
  <button type="button" onclick={make}>Make the file</button>
  <p class="status" role="status">{status}</p>
</section>
{#if text}
  <section class="card" aria-labelledby="{id}-file">
    <h2 id="{id}-file" tabindex="-1" bind:this={result}>Your feedback file</h2>
    <p>
      This is everything in it. Nothing is saved until you press the button below it.
    </p>
    <pre class="file">{text}</pre>
    <SaveButton label="Save the file" what="feedback file" make={toSave} />
  </section>
{/if}
