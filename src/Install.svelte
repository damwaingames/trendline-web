<script lang="ts">
import { tick } from "svelte";
import { install, isPhoneOrPad, type Way } from "./install.svelte";

type Props = {
  way: Way;
  /** Only where it's suggested. The backup page always has the steps. */
  onhide?: () => Promise<void>;
  /** Moves focus, as this has gone and so has the button they pressed. */
  ongone: () => void;
};
let { way, onhide, ongone }: Props = $props();
const id = $props.id();

async function press(done: Promise<void> | undefined) {
  await done;
  await tick();
  ongone();
}
</script>

<section class="card" aria-labelledby="{id}-install">
  {#if way === "button"}
    <h2 id="{id}-install">Install this app</h2>
    <p>
      It gets its own icon, and works without a connection. What you've logged comes
      with it.
    </p>
  {:else}
    <h2 id="{id}-install">Put this {way.on} your {way.name}</h2>
    <p>{way.why}</p>
    <ol>
      <li>
        {#if onhide}
          <a href="#backup">Save a backup</a>
        {:else}
          Save a backup
        {/if}{isPhoneOrPad ? ", and choose Save to Files." : "."}
      </li>
      <li>{way.add}</li>
      <li>
        Open trendline from your {way.name}, choose Restore a backup, and pick that
        file.
      </li>
      <li>
        From then on, only use the one {way.on} your {way.name}. The two don't share
        entries.
      </li>
    </ol>
  {/if}
  {#if onhide || way === "button"}
    <div class="buttons">
      {#if way === "button"}
        <button type="button" onclick={() => press(install())}>Install</button>
      {/if}
      {#if onhide}
        <button type="button" class="quiet" onclick={() => press(onhide())}>
          Not now
        </button>
      {/if}
    </div>
  {/if}
</section>
