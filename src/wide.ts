import { MediaQuery } from "svelte/reactivity";

/**
 * Whether there's room for the desktop layout. styles/desktop.css has the same width, and
 * does everything it can. This is only for what it can't, such as a list being a table.
 * It's in em so that someone with very large text gets the phone layout.
 */
export const wide = new MediaQuery("min-width: 75em");
