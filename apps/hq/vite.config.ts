import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    // In development the page asks the access service for everything under /api.
    proxy: { "/api": "http://localhost:8787" },
  },
  test: {
    environment: "jsdom",
    // One time zone for every test, whatever the machine says: times on screen are local.
    env: { TZ: "Europe/Istanbul" },
    setupFiles: ["src/test/setup.ts"],
    css: false,
  },
});
