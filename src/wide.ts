import { MediaQuery } from "svelte/reactivity";

/**
 * Whether there's room for the desktop layout. src/app.css has the same width, and the
 * desktop styles do everything they can. This is only for what they can't, such as a list
 * being a table. It's in em so that someone with very large text gets the phone layout.
 */
export const wide = new MediaQuery("min-width: 56em");

/**
 * Whether there's also room for something beside the main thing on a page, such as a day
 * beside the table of them. The desktop styles have the same width.
 */
export const roomBeside = new MediaQuery("min-width: 75em");
