/** Checks that the version number goes up when a branch changes the app. */
import { execFileSync } from "node:child_process";
import { isDeepStrictEqual } from "node:util";

/** Everything that ends up on the site. "dependencies" is checked too. */
const APP = ["src", "offline", "public", "index.html", "vite.config.ts"];

const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8" });
const packageAt = (commit: string) => JSON.parse(git("show", `${commit}:package.json`));

/** Its three numbers, or null if it isn't written like 0.1.0. */
const parse = (version: unknown) =>
  /^\d+\.\d+\.\d+$/.test(String(version))
    ? String(version).split(".").map(Number)
    : null;

function isHigher(next: number[], old: number[]) {
  const at = next.findIndex((number, n) => number !== old[n]);
  return at !== -1 && next[at] > old[at];
}

const base = git("merge-base", "origin/main", "HEAD").trim();
const before = packageAt(base);
const after = packageAt("HEAD");
// A file that moved out of one of these has changed the app too.
const changed = git("diff", "--name-only", "--no-renames", base, "HEAD", "--", ...APP)
  .split("\n")
  .filter(Boolean);
if (!isDeepStrictEqual(before.dependencies, after.dependencies)) {
  changed.push('"dependencies" in package.json');
}
// The app shows it, so it can't go down by itself either.
if (before.version !== after.version) changed.push('"version" in package.json');

const old = parse(before.version);
const next = parse(after.version);
if (changed.length && !(next && (!old || isHigher(next, old)))) {
  const [major, minor, patch] = old ?? [0, 0, 0];
  console.error(
    `This branch changes the app, so it needs a ${old ? `version higher than ${before.version}` : "version"}. package.json has ${after.version ?? "none"}.
Change "version" in package.json to ${major}.${minor + 1}.0 for a new feature, or ${major}.${minor}.${patch + 1} for a fix.
What changed:
${changed.map((name) => `  ${name}`).join("\n")}`,
  );
  process.exit(1);
}
