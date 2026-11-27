import { defineConfig } from "vitest/config";

// The root tests the scripts and the deploy files in infra/. Each package runs its own tests.
export default defineConfig({
  test: { include: ["scripts/**/*.test.ts", "infra/**/*.test.ts"] },
});
