<script lang="ts">
import { onMount, type Snippet, tick } from "svelte";
import { hold } from "./busy";
import { ScalesChanged } from "./scales";

/** What to do, and what to say once it's done. */
export interface Change {
  save: () => Promise<void>;
  says: string;
}
type Props = {
  title: string;
  /** null if something in the fields is wrong. */
  read: () => Change | null;
  /** Only for something that's already saved. */
  removal?: Change & { question: string };
  children: Snippet;
  onchanged: () => Promise<void>;
  /** What was done, if anything. It's only announced if it's shown after this closes. */
  onclose: (done: string) => void;
};
let { title, read, removal, children, onchanged, onclose }: Props = $props();
const id = $props.id();

let dialog: HTMLDialogElement;
let form: HTMLFormElement;
let keep = $state<HTMLButtonElement>();
let ask = $state<HTMLButtonElement>();
let removing = $state(false);
let failed = $state("");
let done = "";

onMount(() => {
  dialog.showModal();
  return hold();
});

async function make({ save, says }: Change) {
  failed = "";
  try {
    await save();
  } catch (error) {
    failed = "This couldn't be saved. What you chose is still here.";
    if (error instanceof ScalesChanged) {
      await onchanged();
      failed = error.message;
    }
    return;
  }
  await onchanged();
  done = says;
  dialog.close();
}

async function submit(event: SubmitEvent) {
  event.preventDefault();
  const found = read();
  if (found) return make(found);
  await tick();
  form.querySelector<HTMLElement>(".wrong input")?.focus();
}

async function askFirst(isAsking: boolean) {
  removing = isAsking;
  failed = "";
  await tick();
  (isAsking ? keep : ask)?.focus();
}
</script>

<dialog bind:this={dialog} aria-labelledby="{id}-title" onclose={() => onclose(done)}>
  <h2 id="{id}-title">{title}</h2>
  <form bind:this={form} onsubmit={submit} novalidate hidden={removing}>
    {@render children()}
    <div class="buttons">
      <button type="submit">Save</button>
      {#if removal}
        <button
          type="button"
          class="quiet"
          bind:this={ask}
          onclick={() => askFirst(true)}
        >
          Remove
        </button>
      {/if}
      <button type="button" class="quiet" onclick={() => dialog.close()}>Cancel</button>
    </div>
  </form>
  {#if removing && removal}
    <p id="{id}-question">{removal.question}</p>
    <div class="buttons">
      <button
        type="button"
        aria-describedby="{id}-question"
        onclick={() => make(removal)}
      >
        Remove
      </button>
      <button
        type="button"
        class="quiet"
        aria-describedby="{id}-question"
        bind:this={keep}
        onclick={() => askFirst(false)}
      >
        Keep it
      </button>
    </div>
  {/if}
  <p class="status" role="status">{failed}</p>
</dialog>
