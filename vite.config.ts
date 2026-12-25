import { defineConfig } from "vite";
import vinext from "vinext";
import { nitro } from "nitro/vite";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig(({ command }) => ({
  // The Nitro SSR bundle mis-wraps tslib's UMD entry used by Radix Select.
  // Bundle the official ESM helpers so the dashboard can render in production.
  resolve: command === "build" ? {
    alias: [{ find: /^tslib$/, replacement: "tslib/tslib.es6.mjs" }],
  } : undefined,
  plugins: [
    tailwindcss(),
    vinext(),
    ...(command === "build" ? [nitro()] : []),
  ],
}));
