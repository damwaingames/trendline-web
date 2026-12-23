<script lang="ts">
import { example } from "./example";
import { firstOpened } from "./first-opened";

const kg = new Intl.NumberFormat("en-GB", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});
const kcal = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 0 });
const time = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "long",
  timeStyle: "short",
});
</script>

<main>
  <h1>trendline</h1>
  <p><strong>This app isn't ready to use yet.</strong></p>
  <p>
    It will work out your trend weight, your TDEE (the calories you burn in a day) and
    weekly calorie targets from the weight and food you log. There's no account, and
    what you log will stay in your browser.
  </p>

  <h2>What works so far</h2>
  <p data-testid="example">
    {#await example()}
      Working out an example…
    {:then { trend_kg, tdee }}
      The calculations: two weeks of made-up entries give a trend weight of
      {kg.format(trend_kg)} kg and a TDEE of {kcal.format(tdee)} kcal.
    {:catch}
      The calculations don't run in this browser.
    {/await}
  </p>
  <p data-testid="first-opened">
    {#await firstOpened()}
      Checking what's saved…
    {:then first}
      Saving: you first opened this page on {time.format(first)}. That's only saved in
      this browser.
    {:catch}
      This browser didn't let the page save anything.
    {/await}
  </p>

  <p>
    <a href="https://github.com/damwaingames/trendline-web">Source code on GitHub</a>
  </p>
</main>
