<script lang="ts">
import { makeBackup } from "./backup";
import { today } from "./days";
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

let made = today();

async function make() {
  made = today();
  const { settings, days, weeks } = await readAll();
  if (!settings) return "There's nothing to back up yet.";
  return makeBackup({ settings, days, weeks }, made);
}

async function remember() {
  await saveLastBackup(made);
  await onchanged();
}
</script>

<SaveButton {label} what="backup" {quiet} {make} onsaved={remember} />
