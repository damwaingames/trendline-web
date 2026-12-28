/** Where an arrow key, Home or End goes from one of `count` rows, or null if it doesn't. */
export function rowAfter(
  { key, ctrlKey, altKey, metaKey }: KeyboardEvent,
  at: number,
  count: number,
): number | null {
  if (ctrlKey || altKey || metaKey) return null;
  const last = count - 1;
  const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: last }[key];
  return to === undefined ? null : Math.min(last, Math.max(0, to));
}

/** Moves focus between the buttons in something, for a list with one stop for Tab. */
export function moveFocus(event: KeyboardEvent & { currentTarget: HTMLElement }) {
  const all = [...event.currentTarget.querySelectorAll("button")];
  const at = all.indexOf(document.activeElement as HTMLButtonElement);
  const to = at === -1 ? null : rowAfter(event, at, all.length);
  if (to === null) return;
  event.preventDefault();
  all[to].focus();
}
