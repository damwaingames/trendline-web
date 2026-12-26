<script lang="ts">
import { hold } from "./busy";
import { type Day, today } from "./days";
import { isPhoneOrPad } from "./install.svelte";

type Props = {
  label: string;
  /** What it makes, such as "backup". */
  what: string;
  /** For when it isn't the main thing to press. */
  quiet?: boolean;
  /** The file, dated the day it's made, or why there isn't one. */
  make: (made: Day) => Promise<File | string>;
  /** Once the browser has it. */
  onsaved?: (made: Day) => Promise<void>;
};
let { label, what, quiet = false, make, onsaved }: Props = $props();

let status = $state("");
let unshared = $state(false);
let button: HTMLButtonElement;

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
async function save(share: boolean): Promise<string> {
  const done = hold();
  unshared = false;
  try {
    const made = today();
    const file = await make(made);
    if (typeof file === "string") return file;
    const sharing = share && navigator.canShare?.({ files: [file] });
    if (sharing) {
      try {
        await navigator.share({ files: [file] });
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") {
          return `The share sheet was closed, so no ${what} was made.`;
        }
        unshared = true;
        return "This couldn't be shared.";
      }
    } else download(file);
    await onsaved?.(made);
    return sharing
      ? `${what[0].toUpperCase()}${what.slice(1)} made. Check that it's where you saved it.`
      : `The ${what} has gone to your browser's downloads. Check that it's there.`;
  } catch {
    return `Something went wrong, so the ${what} may not have been saved.`;
  } finally {
    done();
  }
}

async function press(share: boolean) {
  // So that saying the same thing again is still announced.
  status = "";
  status = await save(share);
}

function downloadInstead() {
  // The one they pressed is about to go.
  button.focus();
  press(false);
}
</script>

<div class="buttons">
  <button
    type="button"
    class={{ quiet }}
    bind:this={button}
    onclick={() => press(isPhoneOrPad)}
  >
    {label}
  </button>
  {#if unshared}
    <button type="button" class="quiet" onclick={downloadInstead}>
      Download it instead
    </button>
  {/if}
</div>
<p class="status" role="status">{status}</p>
