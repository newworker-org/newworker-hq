// The hub to press, without a service: the real app (src/hub/) over a played server (preview/played.ts), as a folder of
// static files that opens from any address. `pnpm hub:preview` writes it to apps/hq/dist-preview/.
// The app that is deployed is built by vite.config.ts, which does not know this folder (src/hub/dist.test.ts).

import { resolve } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  root: resolve(import.meta.dirname, "preview"),
  // Every address inside the folder is relative: it works under any path and in a frame.
  base: "./",
  publicDir: false,
  plugins: [react(), tailwindcss()],
  build: { outDir: resolve(import.meta.dirname, "dist-preview"), emptyOutDir: true },
});
