import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // In development the page asks the access service for everything under /api.
    proxy: { "/api": "http://localhost:8787" },
  },
});
