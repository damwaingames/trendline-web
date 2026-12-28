<script lang="ts">
import { saveShortcuts } from "./storage";

type Props = { on: boolean; onchanged: () => Promise<void> };
let { on, onchanged }: Props = $props();
const id = $props.id();

let status = $state("");

async function change(next: boolean) {
  status = "";
  try {
    await saveShortcuts(next);
  } catch {
    status = "This couldn't be saved.";
  }
  await onchanged();
}
</script>

<!-- Only the desktop layout has any. -->
<section class="card only-wide" aria-labelledby="{id}-keys">
  <h2 id="{id}-keys">Keyboard</h2>
  <label class="tick">
    <input type="checkbox" aria-describedby="{id}-hint" bind:checked={() => on, change}>
    <span>Use keyboard shortcuts</span>
  </label>
  <p class="hint" id="{id}-hint">
    L goes to today's weight, and 1 to 6 change page. This saves as you change it, in
    this browser only.
  </p>
  <p class="status" role="status">{status}</p>
</section>
