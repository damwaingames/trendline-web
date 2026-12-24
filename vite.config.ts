import { createHash } from "node:crypto";
import { globSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineConfig, type Plugin, transformWithOxc, type UserConfig } from "vite";
import { OFFLINE } from "./offline/switch.ts";

// GitHub Pages can't send headers, so the policy goes in the page.
const policy = [
  "default-src 'none'",
  // Lets WebAssembly run, but not eval.
  "script-src 'self' 'wasm-unsafe-eval'",
  "worker-src 'self'",
  "manifest-src 'self'",
  "style-src 'self'",
  "img-src 'self'",
  "connect-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

const { version } = JSON.parse(
  readFileSync(join(import.meta.dirname, "package.json"), "utf8"),
);

/** Only for builds, as Vite's dev server puts styles inline. */
const contentSecurityPolicy: Plugin = {
  name: "content-security-policy",
  apply: "build",
  transformIndexHtml: () => [
    {
      tag: "meta",
      attrs: { "http-equiv": "Content-Security-Policy", content: policy },
      injectTo: "head-prepend",
    },
  ],
};

const digest = (data: string | Buffer, encoding: "hex" | "base64") =>
  createHash("sha256").update(data).digest(encoding);

/** Writes sw.js last, as it lists every other file in the build and what's in it. */
function serviceWorker(offline: boolean): Plugin {
  const file = join(
    import.meta.dirname,
    "offline",
    offline ? "worker.ts" : "remove.ts",
  );
  let folder = "";
  return {
    name: "service-worker",
    apply: "build",
    configResolved({ root, build }) {
      folder = resolve(root, build.outDir);
    },
    writeBundle: {
      order: "post",
      sequential: true,
      async handler() {
        const { code } = await transformWithOxc(readFileSync(file, "utf8"), file, {
          sourcemap: false,
        });
        const files = globSync("**/*.*", { cwd: folder })
          .filter((path) => path !== "sw.js")
          .sort()
          .map((path) => [
            path === "index.html" ? "/" : `/${path}`,
            `sha256-${digest(readFileSync(join(folder, path)), "base64")}`,
          ]);
        const list = JSON.stringify(Object.fromEntries(files), null, 2);
        const version = digest(list + code, "hex").slice(0, 16);
        const filled = `const FILES = ${list};\nconst VERSION = "${version}";\n${code}`;
        writeFileSync(join(folder, "sw.js"), offline ? filled : code);
      },
    },
  };
}

export const site = (offline: boolean): UserConfig => ({
  plugins: [svelte(), contentSecurityPolicy, serviceWorker(offline)],
  define: { __OFFLINE__: offline, __VERSION__: JSON.stringify(version) },
  // The policy blocks data: addresses, which Vite uses for small files.
  build: { assetsInlineLimit: 0 },
});

export default defineConfig(({ command }) => site(OFFLINE && command === "build"));
