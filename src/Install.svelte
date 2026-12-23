<script lang="ts">
import { install, type Way } from "./install.svelte";

type Props = {
  way: Way;
  /** Only where it's suggested. The backup page always has the steps. */
  onhide?: () => void;
};
let { way, onhide }: Props = $props();
const id = $props.id();

const place = $derived(way === "dock" ? "Dock" : "Home Screen");
</script>

<section class="card" aria-labelledby="{id}-install">
  {#if way === "button"}
    <h2 id="{id}-install">Install this app</h2>
    <p>
      It gets its own icon, and works without a connection. What you've logged comes
      with it.
    </p>
  {:else}
    <h2 id="{id}-install">Put this {way === "dock" ? "in" : "on"} your {place}</h2>
    <p>
      {#if way === "dock"}
        Safari can delete what you've logged if you don't open this for a week. An app
        in your Dock keeps its own entries, separate from Safari's.
      {:else}
        Your browser can delete what you've logged if you don't open this for a week. It
        doesn't do that to an app on your Home Screen.
      {/if}
    </p>
    <ol>
      <li>
        {#if onhide}
          <a href="#backup">Save a backup</a>
        {:else}
          Save a backup
        {/if}{way === "dock" ? "." : ", and choose Save to Files."}
      </li>
      {#if way === "dock"}
        <li>In Safari's menus, choose File, then Add to Dock.</li>
      {:else}
        <li>
          Tap your browser's Share button, which may be in its ⋯ menu. Choose Add to
          Home Screen, and leave Open as Web App on.
        </li>
      {/if}
      <li>
        Open trendline from your {place}, choose Restore a backup, and pick that file.
      </li>
      <li>
        From then on, only use the one {way === "dock" ? "in" : "on"} your {place}. The
        two don't share entries.
      </li>
    </ol>
  {/if}
  {#if onhide || way === "button"}
    <div class="buttons">
      {#if way === "button"}
        <button type="button" onclick={install}>Install</button>
      {/if}
      {#if onhide}
        <button type="button" class="quiet" onclick={onhide}>Not now</button>
      {/if}
    </div>
  {/if}
</section>
