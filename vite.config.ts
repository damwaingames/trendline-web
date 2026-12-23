import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineConfig, type Plugin } from "vite";

// GitHub Pages can't send headers, so the policy goes in the page.
const policy = [
  "default-src 'none'",
  // Lets WebAssembly run, but not eval.
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self'",
  "img-src 'self'",
  "connect-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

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

export default defineConfig({
  plugins: [svelte(), contentSecurityPolicy],
  // The policy blocks data: addresses, which Vite uses for small files.
  build: { assetsInlineLimit: 0 },
});
