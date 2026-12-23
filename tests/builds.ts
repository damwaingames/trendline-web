/** Different builds of the app, on a server that can swap them or stop answering. */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { test as base } from "@playwright/test";
import { build, type Plugin } from "vite";
import { site } from "../vite.config.ts";

/** Which one it is shows at the bottom of every page. */
export type Name =
  /** Has no service worker, like the site did before it had one. */
  | "before"
  | "first"
  | "second"
  /** Adds something to the database. */
  | "upgraded"
  /** Its service worker answers everything with an error. */
  | "broken"
  /** What switch.ts makes when it's false. */
  | "off";

interface Site {
  url: string;
  /** Puts another build there, as a deploy does. */
  deploy(name: Name): void;
  /** Answers with part of another build, as can happen during a deploy. */
  mix(path: string, name: Name | null): void;
  /** Stops answering, as if there's no connection. */
  offline(yes: boolean): void;
  /** Everything the server's been asked for. */
  asked: string[];
}

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".wasm": "application/wasm",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webmanifest": "application/manifest+json",
};

/** Changes the source, and stops if there's nothing to change. */
const change = (file: string, old: string, next: string): Plugin => ({
  name: `change ${file}`,
  enforce: "pre",
  transform(code, id) {
    if (!id.endsWith(`/src/${file}`)) return;
    if (!code.includes(old)) throw new Error(`${file} has no "${old}"`);
    return code.replace(old, () => next);
  },
});

async function make(folder: string, name: Name) {
  const { plugins = [], ...config } = site(name !== "before" && name !== "off");
  const changes = [change("App.svelte", "Source code on GitHub", `The ${name} build`)];
  if (name === "upgraded") {
    const last = 'database.createObjectStore("weeks", { keyPath: "start" });';
    changes.push(
      change("storage.ts", "const VERSION = 2;", "const VERSION = 3;"),
      change("storage.ts", last, `${last} database.createObjectStore("more");`),
    );
  }
  const outDir = join(folder, name);
  await build({
    ...config,
    plugins: [...changes, ...plugins],
    configFile: false,
    logLevel: "error",
    build: { ...config.build, outDir, emptyOutDir: true },
  });
  if (name === "before") rmSync(join(outDir, "sw.js"));
  if (name === "broken") {
    writeFileSync(
      join(outDir, "sw.js"),
      `self.addEventListener("fetch", (event) => {
        event.respondWith(new Response("Broken", { status: 500 }));
      });`,
    );
  }
}

const NAMES: Name[] = ["before", "first", "second", "upgraded", "broken", "off"];

export const test = base.extend<{ live: Site }, { folder: string }>({
  folder: [
    // biome-ignore lint/correctness/noEmptyPattern: Playwright needs the braces.
    async ({}, use) => {
      const folder = mkdtempSync(join(tmpdir(), "trendline-"));
      for (const name of NAMES) await make(folder, name);
      await use(folder);
      rmSync(folder, { recursive: true });
    },
    { scope: "worker", timeout: 60_000 },
  ],
  live: async ({ folder }, use) => {
    let now: Name = "first";
    let stopped = false;
    const mixed = new Map<string, Name>();
    const asked: string[] = [];
    const server = createServer((request, response) => {
      const path = new URL(request.url ?? "/", "http://localhost").pathname;
      asked.push(path);
      if (stopped) {
        request.socket.destroy();
        return;
      }
      const file = path === "/" ? "/index.html" : path;
      try {
        const body = readFileSync(join(folder, mixed.get(path) ?? now, file));
        response.writeHead(200, {
          "content-type": TYPES[extname(file)],
          // As GitHub Pages does.
          "cache-control": "max-age=600",
        });
        response.end(body);
      } catch {
        response.writeHead(404).end();
      }
    });
    await new Promise<void>((resolve) => server.listen(0, "localhost", resolve));
    await use({
      url: `http://localhost:${(server.address() as AddressInfo).port}/`,
      deploy: (name) => {
        now = name;
      },
      mix: (path, name) => {
        if (name) mixed.set(path, name);
        else mixed.delete(path);
      },
      offline: (yes) => {
        stopped = yes;
        server.closeAllConnections();
      },
      asked,
    });
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  },
});
