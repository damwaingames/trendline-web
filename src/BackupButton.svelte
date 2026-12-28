<script lang="ts">
import { makeBackup } from "./backup";
import type { Day } from "./days";
import SaveButton from "./SaveButton.svelte";
import { readAll, saveLastBackup } from "./storage";

type Props = {
  label: string;
  /** For when it isn't the main thing to press. */
  quiet?: boolean;
  /** Resolves once the last backup shown is up to date. */
  onchanged: () => Promise<void>;
};
let { label, quiet, onchanged }: Props = $props();

async function make(made: Day) {
  const { settings, ...records } = await readAll();
  if (!settings) return "There's nothing to back up yet.";
  return makeBackup({ settings, ...records }, made);
}

async function remember(made: Day) {
  await saveLastBackup(made);
  await onchanged();
}
</script>

<SaveButton {label} what="backup" {quiet} {make} onsaved={remember} />
