<script lang="ts">
import { makeBackup } from "./backup";
import { hold } from "./busy";
import { today } from "./days";
import { isPhoneOrPad } from "./install.svelte";
import { readAll, saveLastBackup } from "./storage";

type Props = {
  label: string;
  /** For when it isn't the main thing to press. */
  quiet?: boolean;
  /** Resolves once the last backup shown is up to date. */
  onchanged: () => Promise<void>;
};
let { label, quiet = false, onchanged }: Props = $props();

let status = $state("");
let unshared = $state(false);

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

async function press(share: boolean) {
  status = await backUp(share);
}
</script>

<div class="buttons">
  <button type="button" class={{ quiet }} onclick={() => press(isPhoneOrPad)}>
    {label}
  </button>
  {#if unshared}
    <button type="button" class="quiet" onclick={() => press(false)}>
      Download it instead
    </button>
  {/if}
</div>
<p class="status" role="status">{status}</p>
