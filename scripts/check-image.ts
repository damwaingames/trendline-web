/** Checks that GitHub Actions tests with the same version of Playwright as package.json. */
import { readFileSync } from "node:fs";

const read = (path: string) =>
  readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

const { version } = JSON.parse(read("node_modules/@playwright/test/package.json"));
const image = /playwright:v([\d.]+)-noble@sha256:[\da-f]{64}$/m.exec(
  read(".github/workflows/checks.yml"),
);
if (image?.[1] !== version) {
  console.error(
    `Playwright is ${version}, but checks.yml ${image ? `has the image for ${image[1]}` : "has no pinned image for it"}.
Use mcr.microsoft.com/playwright:v${version}-noble there, with its digest:
curl -sI https://mcr.microsoft.com/v2/playwright/manifests/v${version}-noble -H 'Accept: application/vnd.oci.image.index.v1+json' | grep -i digest`,
  );
  process.exit(1);
}
