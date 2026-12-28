<script lang="ts">
import { MENU, type PageName } from "./pages";
import { wide } from "./wide";

type Props = {
  page: PageName;
  /** A care team's diet has nothing to plan. */
  supervised: boolean;
  shortcuts: boolean;
  /** Goes to today's weight. */
  onlog: () => void;
};
let { page, supervised, shortcuts, onlog }: Props = $props();

/** Each keeps its number, whichever of the others are there. */
const items = $derived(
  MENU.map((item, n) => ({ ...item, key: String(n + 1) })).filter(
    (item) => !(supervised && item.page === "plan"),
  ),
);

/** Inputs where a letter or a number doesn't type or choose anything. */
const NOT_TYPED = ["button", "checkbox", "file", "radio", "range"];
const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLInputElement
    ? !NOT_TYPED.includes(target.type)
    : target instanceof HTMLElement && target.matches("select, textarea");

function press(event: KeyboardEvent) {
  if (!wide.current || !shortcuts || event.defaultPrevented) return;
  if (event.ctrlKey || event.altKey || event.metaKey || isTyping(event.target)) return;
  if (document.querySelector("dialog:modal")) return;
  const item = items.find(({ key }) => key === event.key);
  if (item) location.hash = `#${item.page}`;
  else if (event.key.toLowerCase() === "l") onlog();
  else return;
  // Or the letter goes in the box it's just moved to.
  event.preventDefault();
}
</script>

<svelte:window onkeydown={press} />

<!-- Only the desktop layout shows this. -->
<nav aria-label="Pages">
  <p class="brand">trendline</p>
  {#each items as item (item.page)}
    <a
      href="#{item.page}"
      aria-current={item.page === page
        ? "page"
        : item.has.includes(page)
          ? "true"
          : undefined}
      aria-keyshortcuts={shortcuts ? item.key : undefined}
    >
      {item.label}
      {#if shortcuts}
        <kbd aria-hidden="true">{item.key}</kbd>
      {/if}
    </a>
  {/each}
  {#if shortcuts}
    <p class="keys">Press L to log, or 1 to 6 to change page.</p>
  {/if}
</nav>
