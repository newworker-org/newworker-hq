import { defineConfig } from "vitest/config";

// The root tests the scripts, the deploy files in infra/ and the maker in eval/. Each package runs its own tests.
export default defineConfig({
  test: { include: ["scripts/**/*.test.ts", "infra/**/*.test.ts", "eval/**/*.test.ts"] },
});
