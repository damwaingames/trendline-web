<script lang="ts">
import ChangeDialog, { type Change } from "./ChangeDialog.svelte";
import Field from "./Field.svelte";
import type { Rename } from "./records";
import { nameAfter, refuseName, renamesSince } from "./scales";
import { renameScale } from "./storage";

type Props = {
  /** What it's called when this opens. */
  device: string;
  scales: readonly string[];
  renamed_scales: readonly Rename[];
  onchanged: () => Promise<void>;
  /** It's told what the scale's called by then too. */
  onclose: (done: string, device: string) => void;
};
let { device, scales, renamed_scales, onchanged, onclose }: Props = $props();

// It's made again each time it's opened, so it keeps what's typed.
// svelte-ignore state_referenced_locally
const [opened, before] = [renamed_scales, device];
let name = $state(before);
let problem = $state<string>();

/** Another tab can rename it, or give its name to another, while this is open. */
const now = $derived(nameAfter(renamesSince(opened, renamed_scales), before));

function read(): Change | null {
  const to = name.trim();
  if (now === null || !scales.includes(now)) {
    problem = "This scale isn't here any more. Another tab may have changed it.";
    return null;
  }
  if (to === now) return { save: async () => {}, says: "" };
  const change = { from: now, to };
  const seen = renamed_scales;
  problem = refuseName(scales, change) || undefined;
  return problem
    ? null
    : { save: () => renameScale(change, seen), says: `It's called ${to} now.` };
}
</script>

<ChangeDialog
  title="Rename {device || "your scale"}"
  {read}
  {onchanged}
  onclose={(done) => onclose(done, now ?? "")}
>
  <Field
    label="New name"
    type="text"
    hint="Past readings get it too. If you've reset the scale or changed its mode, keep this name, and use Another scale when you next log."
    bind:problem
    bind:value={name}
  />
</ChangeDialog>
