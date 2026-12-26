import { resolve } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    {
      // In development too, everything under /c is the customer's page.
      name: "customer-page",
      configureServer: (server) => {
        server.middlewares.use((req, _res, next) => {
          if (/^\/c([/?]|$)/.test(req.url ?? "")) req.url = "/door.html";
          next();
        });
      },
    },
  ],
  server: {
    port: 5173,
    // In development the page asks the access service for everything under /api (HQ_API: another port, as "pnpm demo
    // --port 8800" takes).
    proxy: { "/api": process.env.HQ_API ?? "http://localhost:8787" },
  },
  // Three pages: the HQ, the prospect's page (share.html, served at /p/<token>), and the customer's door (door.html,
  // served at /c and under it).
  build: {
    rollupOptions: {
      input: {
        index: resolve(import.meta.dirname, "index.html"),
        share: resolve(import.meta.dirname, "share.html"),
        door: resolve(import.meta.dirname, "door.html"),
      },
    },
  },
  test: {
    environment: "jsdom",
    // One time zone for every test, whatever the machine says: times on screen are local.
    env: { TZ: "Europe/Istanbul" },
    setupFiles: ["src/test/setup.ts"],
    css: false,
  },
});
