import { defineConfig } from "vitest/config";

// The root only tests the scripts. Each package runs its own tests.
export default defineConfig({
  test: { include: ["scripts/**/*.test.ts"] },
});
