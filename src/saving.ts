/** What's saved now doesn't allow this. The message says so, and what to do. */
export class Refused extends Error {}

/**
 * What to say if something couldn't be saved. If another tab is why, it reads everything
 * again first, so that their next try goes by what's there now.
 */
export async function whyNotSaved(
  error: unknown,
  kept: string,
  refresh: () => Promise<void>,
): Promise<string> {
  if (!(error instanceof Refused)) return `This couldn't be saved. ${kept}`;
  await refresh();
  return error.message;
}
